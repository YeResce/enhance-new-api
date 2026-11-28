package model

import (
	"crypto/sha256"
	"fmt"
	"math"
	"sync"
	"sync/atomic"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/registrationrule"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type CustomRulePosition struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type CustomRuleDocument struct {
	Policy registrationrule.Policy       `json:"policy"`
	Layout map[string]CustomRulePosition `json:"layout"`
}
type CustomRuleState struct {
	Document  CustomRuleDocument         `json:"document"`
	Revision  string                     `json:"revision"`
	Compiled  *registrationrule.Compiled `json:"-"`
	LoadError error                      `json:"-"`
}

var customRuleState atomic.Pointer[CustomRuleState]
var customRuleMutex sync.Mutex
var ErrCustomRuleConflict = common.NewMessage("Rules changed elsewhere. Reload before saving.")

func defaultCustomRuleRaw() string {
	return `{"policy":` + registrationrule.DefaultPolicy + `,"layout":{}}`
}

func ParseCustomRuleDocument(raw string) (*CustomRuleState, error) {
	if len(raw) > registrationrule.MaxBytes {
		return nil, common.NewMessage("Invalid custom rule configuration")
	}
	var object map[string]common.RawMessage
	if common.UnmarshalJsonStr(raw, &object) != nil || len(object) != 2 || object["policy"] == nil || object["layout"] == nil {
		return nil, common.NewMessage("Invalid custom rule configuration")
	}
	compiled, err := registrationrule.Compile(string(object["policy"]))
	if err != nil {
		return nil, common.NewMessage("Invalid custom rule configuration: {{detail}}", map[string]any{"detail": err.Error()})
	}
	var layout map[string]CustomRulePosition
	if common.Unmarshal(object["layout"], &layout) != nil || layout == nil || len(layout) > 50 {
		return nil, common.NewMessage("Invalid custom rule configuration")
	}
	ids := map[string]bool{}
	for _, rule := range compiled.Policy.Rules {
		ids[rule.ID] = true
	}
	for id, position := range layout {
		if !ids[id] || math.IsNaN(position.X) || math.IsNaN(position.Y) || math.IsInf(position.X, 0) || math.IsInf(position.Y, 0) || math.Abs(position.X) > 100000 || math.Abs(position.Y) > 100000 {
			return nil, common.NewMessage("Invalid custom rule configuration")
		}
	}
	return &CustomRuleState{Document: CustomRuleDocument{Policy: compiled.Policy, Layout: layout}, Revision: customRuleRevision(raw), Compiled: compiled}, nil
}

// customRuleRevision identifies the exact stored bytes, so identical content
// always carries the same revision.
func customRuleRevision(raw string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(raw)))
}

func CurrentCustomRules() *CustomRuleState {
	if state := customRuleState.Load(); state != nil {
		return state
	}
	state, _ := ParseCustomRuleDocument(defaultCustomRuleRaw())
	return state
}

// Invalid persisted rules fail closed at runtime, while root can still read the
// revision and replace them. A malformed update never replaces a valid snapshot.
func applyCustomRules(raw string) error {
	state, err := ParseCustomRuleDocument(raw)
	if err != nil {
		failed := *CurrentCustomRules()
		failed.LoadError = err
		failed.Revision = customRuleRevision(raw)
		customRuleState.Store(&failed)
		return err
	}
	customRuleState.Store(state)
	return nil
}

// SaveCustomRules uses an exact-value compare-and-swap inside the transaction,
// so concurrent administrators and different nodes cannot overwrite changes.
func SaveCustomRules(document CustomRuleDocument, revision string) (*CustomRuleState, error) {
	raw, err := common.Marshal(document)
	if err != nil {
		return nil, err
	}
	next, err := ParseCustomRuleDocument(string(raw))
	if err != nil {
		return nil, err
	}
	customRuleMutex.Lock()
	defer customRuleMutex.Unlock()
	err = DB.Transaction(func(tx *gorm.DB) error {
		row := Option{Key: registrationrule.OptionKey, Value: defaultCustomRuleRaw()}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := lockForUpdate(tx).Where(&Option{Key: registrationrule.OptionKey}).First(&row).Error; err != nil {
			return err
		}
		currentRevision := customRuleRevision(row.Value)
		if revision != currentRevision {
			return ErrCustomRuleConflict
		}
		if row.Value == string(raw) {
			return nil
		}
		result := tx.Model(&Option{}).Where(map[string]any{"key": registrationrule.OptionKey, "value": row.Value}).Update("value", string(raw))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrCustomRuleConflict
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	common.OptionMapRWMutex.Lock()
	if common.OptionMap == nil {
		common.OptionMap = map[string]string{}
	}
	common.OptionMap[registrationrule.OptionKey] = string(raw)
	customRuleState.Store(next)
	common.OptionMapRWMutex.Unlock()
	BumpSyncTopic(SyncTopicOptions)
	return next, nil
}
