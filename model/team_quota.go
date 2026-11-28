package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Ledger kinds (§7.1 team_quota_ledger.kind).
const (
	TeamLedgerKindGrant      = "grant"
	TeamLedgerKindConsume    = "consume"
	TeamLedgerKindRefund     = "refund"
	TeamLedgerKindReset      = "reset"
	TeamLedgerKindAdjust     = "adjust"
	TeamLedgerKindRefundSeat = "refund_seat"
)

// Usage record status.
const (
	TeamUsageStatusConsumed = "consumed"
	TeamUsageStatusRefunded = "refunded"
	TeamUsageStatusFailed   = "failed"
)

var ErrTeamQuotaAccountNotFound = errors.New("team quota account not found")

// TeamQuotaAccount holds the shared-pool buckets of a team (§5.3). In
// independent mode the base buckets live on seats and only addon/adjust
// balances routed to the pool are stored here when the plan is pooled.
type TeamQuotaAccount struct {
	Id int `json:"id"`

	TeamId int `json:"team_id" gorm:"uniqueIndex"`

	PoolCycleGranted int64 `json:"pool_cycle_granted" gorm:"type:bigint;not null;default:0"`
	PoolCycleUsed    int64 `json:"pool_cycle_used" gorm:"type:bigint;not null;default:0"`
	PoolAddonBalance int64 `json:"pool_addon_balance" gorm:"type:bigint;not null;default:0"`

	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (a *TeamQuotaAccount) BeforeCreate(tx *gorm.DB) error {
	if a.UpdatedAt == 0 {
		a.UpdatedAt = common.GetTimestamp()
	}
	return nil
}

func (a *TeamQuotaAccount) BeforeUpdate(tx *gorm.DB) error {
	a.UpdatedAt = common.GetTimestamp()
	return nil
}

// GetOrCreateTeamQuotaAccount loads the account, creating an empty one when
// missing so readers never fail on a fresh team.
func GetOrCreateTeamQuotaAccount(teamId int) (*TeamQuotaAccount, error) {
	if teamId <= 0 {
		return nil, ErrTeamQuotaAccountNotFound
	}
	var account TeamQuotaAccount
	err := DB.First(&account, "team_id = ?", teamId).Error
	if err == nil {
		return &account, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	account = TeamQuotaAccount{TeamId: teamId}
	if err := DB.Create(&account).Error; err != nil {
		if isDuplicateKeyError(err) {
			// Lost a create race; the winner's row is authoritative.
			if retryErr := DB.First(&account, "team_id = ?", teamId).Error; retryErr == nil {
				return &account, nil
			}
		}
		return nil, err
	}
	return &account, nil
}

// GetTeamQuotaAccountForUpdate locks the account row inside a transaction.
func GetTeamQuotaAccountForUpdate(tx *gorm.DB, teamId int) (*TeamQuotaAccount, error) {
	if tx == nil {
		tx = DB
	}
	var account TeamQuotaAccount
	if err := lockForUpdate(tx).First(&account, "team_id = ?", teamId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamQuotaAccountNotFound
		}
		return nil, err
	}
	return &account, nil
}

// TeamQuotaLedger is append-only; every balance movement carries the balance
// after the change for reconciliation (§15 risk mitigation).
type TeamQuotaLedger struct {
	Id     int `json:"id"`
	TeamId int `json:"team_id" gorm:"index"`

	Delta        int64 `json:"delta" gorm:"type:bigint;not null"`
	BalanceAfter int64 `json:"balance_after" gorm:"type:bigint;not null;default:0"`

	Kind string `json:"kind" gorm:"type:varchar(32);not null"`

	SeatId     int    `json:"seat_id" gorm:"default:0"`
	MemberId   int    `json:"member_id" gorm:"default:0"`
	RequestId  string `json:"request_id" gorm:"type:varchar(64);index"`
	OperatorId int    `json:"operator_id" gorm:"default:0"`

	Note      string `json:"note" gorm:"type:varchar(255);default:''"`
	CreatedAt int64  `json:"created_at" gorm:"bigint"`
}

func (l *TeamQuotaLedger) BeforeCreate(tx *gorm.DB) error {
	if l.CreatedAt == 0 {
		l.CreatedAt = common.GetTimestamp()
	}
	return nil
}

// TeamUsageRecord stores per-request billing details for the team usage views
// (§4.10). It lives in the main database so the log database (possibly
// ClickHouse) never needs a schema change (§7.4).
type TeamUsageRecord struct {
	Id int `json:"id"`

	RequestId string `json:"request_id" gorm:"type:varchar(64);uniqueIndex"`

	TeamId   int `json:"team_id" gorm:"index"`
	MemberId int `json:"member_id" gorm:"index"`
	SeatId   int `json:"seat_id" gorm:"index"`
	TokenId  int `json:"token_id" gorm:"index"`

	Model string `json:"model" gorm:"type:varchar(255);default:''"`
	Group string `json:"group" gorm:"type:varchar(64);default:''"`

	PromptTokens     int   `json:"prompt_tokens" gorm:"type:int;not null;default:0"`
	CompletionTokens int   `json:"completion_tokens" gorm:"type:int;not null;default:0"`
	TotalTokens      int   `json:"total_tokens" gorm:"type:int;not null;default:0"`
	Quota            int64 `json:"quota" gorm:"type:bigint;not null;default:0"`

	// Base/addon split recorded at settlement for reverse refunds (§5.5).
	BaseQuota  int64 `json:"base_quota" gorm:"type:bigint;not null;default:0"`
	AddonQuota int64 `json:"addon_quota" gorm:"type:bigint;not null;default:0"`

	Status string `json:"status" gorm:"type:varchar(16);not null;default:'consumed'"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	SettledAt int64 `json:"settled_at" gorm:"bigint"`
}

func (r *TeamUsageRecord) BeforeCreate(tx *gorm.DB) error {
	if r.CreatedAt == 0 {
		r.CreatedAt = common.GetTimestamp()
	}
	return nil
}

func GetTeamUsageRecordByRequestId(requestId string) (*TeamUsageRecord, error) {
	if requestId == "" {
		return nil, errors.New("request id is empty")
	}
	var record TeamUsageRecord
	if err := DB.First(&record, "request_id = ?", requestId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, gorm.ErrRecordNotFound
		}
		return nil, err
	}
	return &record, nil
}

// UpdateTeamUsageRecordTokens records the final token counts of a settled
// request for the per-request usage view (§4.10).
func UpdateTeamUsageRecordTokens(requestId string, promptTokens int, completionTokens int, totalTokens int) error {
	if requestId == "" {
		return nil
	}
	return DB.Model(&TeamUsageRecord{}).Where("request_id = ?", requestId).
		Updates(map[string]any{
			"prompt_tokens":     promptTokens,
			"completion_tokens": completionTokens,
			"total_tokens":      totalTokens,
		}).Error
}
