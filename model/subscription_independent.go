package model

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	IndependentBillingOption     = "IndependentSubscriptionBillingEnabled"
	IndependentBillingPreference = "subscription_independent"
	SubscriptionKeyPrefix        = "sub_"
)

var (
	ErrIndependentBillingDisabled   = common.NewMessage("Independent subscription billing is disabled")
	ErrIndependentBillingToken      = common.NewMessage("Personal API keys are suspended during independent subscription billing")
	ErrSubscriptionKeyConfiguration = common.NewMessage("Configure CRYPTO_SECRET to enable independent subscription billing")
)

type SubscriptionAPIKey struct {
	SubscriptionId int    `gorm:"primaryKey;autoIncrement:false"`
	Digest         string `gorm:"type:char(64);uniqueIndex;not null" json:"-"`
	EncryptedKey   []byte `json:"-"`
}

type SubscriptionSuspendedToken struct {
	TokenId int `gorm:"primaryKey;autoIncrement:false"`
	UserId  int `gorm:"index;not null"`
	Status  int
}

type SubscriptionTokenPreview struct {
	Id     int    `json:"id"`
	Name   string `json:"name"`
	Status int    `json:"status"`
}

func initializeIndependentBillingOption(db *gorm.DB) error {
	return db.Clauses(clause.OnConflict{DoNothing: true}).
		Create(&Option{Key: IndependentBillingOption, Value: "false"}).Error
}

func IndependentBillingEnabled() (bool, error) {
	var option Option
	err := DB.Where(&Option{Key: IndependentBillingOption}).First(&option).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return option.Value == "true", err
}

func IndependentBillingActive(userId int) (bool, error) {
	var user User
	err := DB.Select("independent_billing_active").First(&user, userId).Error
	return user.IndependentBillingActive, err
}

func lockIndependentBillingOption(tx *gorm.DB) (Option, error) {
	var option Option
	filter := &Option{Key: IndependentBillingOption}
	query := tx.Model(&Option{}).Where(filter)
	// SQLite acquires its transaction write lock before reading the switch.
	if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
		if err := query.UpdateColumn("value", gorm.Expr("value")).Error; err != nil {
			return option, err
		}
	}
	err := lockForUpdate(tx).Where(filter).First(&option).Error
	return option, err
}

func lockIndependentBillingUser(tx *gorm.DB, userId int) (User, error) {
	var user User
	if common.UsingMainDatabase(common.DatabaseTypeSQLite) {
		if err := tx.Model(&User{}).Where("id = ?", userId).
			UpdateColumn("independent_billing_active", gorm.Expr("independent_billing_active")).Error; err != nil {
			return user, err
		}
	}
	err := lockForUpdate(tx).Select("id", "status", "setting", "independent_billing_requested", "independent_billing_active").
		First(&user, userId).Error
	return user, err
}

func independentBillingTokens(tx *gorm.DB, userId int) ([]SubscriptionTokenPreview, error) {
	tokens := []SubscriptionTokenPreview{}
	err := tx.Model(&Token{}).Select("id", "name", "status").
		Where("user_id = ? AND COALESCE(team_id, 0) = 0 AND status <> ?", userId, common.TokenStatusDisabled).
		Order("id").Find(&tokens).Error
	return tokens, err
}

func setIndependentBillingActive(tx *gorm.DB, user User, active bool, tokens []SubscriptionTokenPreview) error {
	if active == user.IndependentBillingActive {
		return nil
	}
	if common.RedisEnabled {
		var keys []string
		if err := tx.Model(&Token{}).Where("user_id = ? AND COALESCE(team_id, 0) = 0", user.Id).
			Pluck("key", &keys).Error; err != nil {
			return err
		}
		for _, key := range keys {
			if err := invalidateTokenCacheForMutation(key); err != nil {
				return err
			}
		}
	}
	if active {
		for _, token := range tokens {
			record := SubscriptionSuspendedToken{TokenId: token.Id, UserId: user.Id, Status: token.Status}
			if err := tx.Create(&record).Error; err != nil {
				return err
			}
			if err := tx.Model(&Token{}).Where("id = ?", token.Id).UpdateColumn("status", common.TokenStatusDisabled).Error; err != nil {
				return err
			}
		}
		var subscriptions []UserSubscription
		if err := tx.Select("id").Where("user_id = ? AND status = ? AND end_time > ?", user.Id, "active", common.GetTimestamp()).
			Find(&subscriptions).Error; err != nil {
			return err
		}
		for _, subscription := range subscriptions {
			if err := ensureSubscriptionAPIKey(tx, subscription.Id); err != nil {
				return err
			}
		}
	} else {
		var suspended []SubscriptionSuspendedToken
		if err := tx.Where("user_id = ?", user.Id).Find(&suspended).Error; err != nil {
			return err
		}
		for _, token := range suspended {
			if err := tx.Model(&Token{}).Where("id = ? AND user_id = ? AND COALESCE(team_id, 0) = 0", token.TokenId, user.Id).
				UpdateColumn("status", token.Status).Error; err != nil {
				return err
			}
		}
		if err := tx.Where("user_id = ?", user.Id).Delete(&SubscriptionSuspendedToken{}).Error; err != nil {
			return err
		}
	}
	return tx.Model(&User{}).Where("id = ?", user.Id).UpdateColumn("independent_billing_active", active).Error
}

func SetIndependentBillingEnabled(enabled bool) error {
	if enabled && strings.TrimSpace(os.Getenv("CRYPTO_SECRET")) == "" {
		return ErrSubscriptionKeyConfiguration
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		option, err := lockIndependentBillingOption(tx)
		if err != nil {
			return err
		}
		if (option.Value == "true") == enabled {
			return nil
		}
		var ids []int
		if err := tx.Model(&User{}).Where("independent_billing_requested = ?", true).Order("id").Pluck("id", &ids).Error; err != nil {
			return err
		}
		for _, id := range ids {
			user, err := lockIndependentBillingUser(tx, id)
			if errors.Is(err, gorm.ErrRecordNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			tokens, err := independentBillingTokens(tx, id)
			if err != nil {
				return err
			}
			if err := setIndependentBillingActive(tx, user, enabled, tokens); err != nil {
				return err
			}
		}
		return tx.Model(&option).UpdateColumn("value", strconv.FormatBool(enabled)).Error
	})
}

// SetSubscriptionBillingPreference returns a fresh preview if confirmation is stale.
func SetSubscriptionBillingPreference(userId int, pref string, confirmed *[]SubscriptionTokenPreview) ([]SubscriptionTokenPreview, error) {
	var preview []SubscriptionTokenPreview
	err := DB.Transaction(func(tx *gorm.DB) error {
		option, err := lockIndependentBillingOption(tx)
		if err != nil {
			return err
		}
		user, err := lockIndependentBillingUser(tx, userId)
		if err != nil {
			return err
		}
		if pref == IndependentBillingPreference {
			if option.Value != "true" {
				return ErrIndependentBillingDisabled
			}
			if user.IndependentBillingActive {
				return nil
			}
			tokens, err := independentBillingTokens(tx, userId)
			if err != nil {
				return err
			}
			if confirmed == nil || !slices.Equal(tokens, *confirmed) {
				preview = tokens
				return nil
			}
			if err := setIndependentBillingActive(tx, user, true, tokens); err != nil {
				return err
			}
			return tx.Model(&user).UpdateColumn("independent_billing_requested", true).Error
		}
		if err := setIndependentBillingActive(tx, user, false, nil); err != nil {
			return err
		}
		setting := user.GetSetting()
		setting.BillingPreference = common.NormalizeBillingPreference(pref)
		settingBytes, err := common.Marshal(setting)
		if err != nil {
			return err
		}
		return tx.Model(&user).UpdateColumns(map[string]any{
			"independent_billing_requested": false,
			"setting":                       string(settingBytes),
		}).Error
	})
	if err == nil && preview == nil {
		err = PublishUserAuthCache(userId)
	}
	return preview, err
}

func subscriptionKeyCipher() (cipher.AEAD, error) {
	secret := os.Getenv("CRYPTO_SECRET")
	if strings.TrimSpace(secret) == "" {
		return nil, ErrSubscriptionKeyConfiguration
	}
	key := sha256.Sum256([]byte("new-api subscription API key encryption v1\x00" + secret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}

func newSubscriptionAPIKey(id int) (*SubscriptionAPIKey, error) {
	aead, err := subscriptionKeyCipher()
	if err != nil {
		return nil, err
	}
	var random [32]byte
	if _, err := rand.Read(random[:]); err != nil {
		return nil, err
	}
	secret := SubscriptionKeyPrefix + hex.EncodeToString(random[:])
	digest := sha256.Sum256([]byte(secret))
	return &SubscriptionAPIKey{
		SubscriptionId: id,
		Digest:         hex.EncodeToString(digest[:]),
		EncryptedKey:   aead.Seal(nil, nil, []byte(secret), []byte(strconv.Itoa(id))),
	}, nil
}

func ensureSubscriptionAPIKey(tx *gorm.DB, id int) error {
	var existing SubscriptionAPIKey
	err := tx.Select("subscription_id").First(&existing, id).Error
	if err == nil {
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	key, err := newSubscriptionAPIKey(id)
	if err != nil {
		return err
	}
	return tx.Create(key).Error
}

func ManageSubscriptionAPIKey(userId, subscriptionId int, reset bool) (string, error) {
	var plaintext string
	err := DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockIndependentBillingUser(tx, userId)
		if err != nil {
			return err
		}
		if !user.IndependentBillingActive {
			return ErrIndependentBillingDisabled
		}
		var subscription UserSubscription
		if err := lockForUpdate(tx).Select("id").First(&subscription, "id = ? AND user_id = ? AND status = ? AND end_time > ?",
			subscriptionId, userId, "active", common.GetTimestamp()).Error; err != nil {
			return err
		}
		if reset {
			key, err := newSubscriptionAPIKey(subscriptionId)
			if err != nil {
				return err
			}
			return tx.Clauses(clause.OnConflict{
				Columns:   []clause.Column{{Name: "subscription_id"}},
				DoUpdates: clause.AssignmentColumns([]string{"digest", "encrypted_key"}),
			}).Create(key).Error
		}
		var key SubscriptionAPIKey
		if err := tx.First(&key, subscriptionId).Error; err != nil {
			return err
		}
		aead, err := subscriptionKeyCipher()
		if err != nil {
			return err
		}
		decrypted, err := aead.Open(nil, nil, key.EncryptedKey, []byte(strconv.Itoa(subscriptionId)))
		if err != nil {
			return err
		}
		plaintext = "sk-" + string(decrypted)
		return nil
	})
	return plaintext, err
}

// SubscriptionToken resolves the current generation and verifies the binding
// against the primary database. The credential is never stored in relay context.
func SubscriptionToken(secret string) (*Token, error) {
	digest := sha256.Sum256([]byte(secret))
	keyDigest := hex.EncodeToString(digest[:])
	sub, err := subscriptionForKeyDigest(keyDigest)
	if err != nil {
		return nil, err
	}
	return &Token{
		Id: -sub.Id, UserId: sub.UserId, Key: keyDigest,
		Name: "subscription #" + strconv.Itoa(sub.Id), Status: common.TokenStatusEnabled,
		ExpiredTime: sub.EndTime, UnlimitedQuota: true, SubscriptionId: sub.Id,
		SubscriptionAmountTotal: sub.AmountTotal, SubscriptionAmountUsed: sub.AmountUsed,
	}, nil
}

func CheckIndependentSubscriptionKey(userId, subscriptionId int, keyDigest string, requireBalance bool) error {
	sub, err := subscriptionForKeyDigest(keyDigest)
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	if sub.UserId != userId || sub.Id != subscriptionId {
		return ErrTokenInvalid
	}
	if requireBalance && subscriptionQuotaAvailable(sub.AmountTotal, sub.AmountUsed) <= 0 {
		return ErrIndependentSubscriptionQuota
	}
	return nil
}

func subscriptionForKeyDigest(keyDigest string) (UserSubscription, error) {
	var sub UserSubscription
	key := DB.Model(&SubscriptionAPIKey{}).Select("subscription_id").Where("digest = ?", keyDigest)
	owners := DB.Model(&User{}).Select("id").
		Where("independent_billing_active = ? AND status = ?", true, common.UserStatusEnabled)
	err := DB.Where("id = (?) AND user_id IN (?) AND status = ? AND end_time > ?",
		key, owners, "active", common.GetTimestamp()).First(&sub).Error
	return sub, err
}
