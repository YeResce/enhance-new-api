package model

import (
	"crypto/subtle"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

var ErrIdentityBindingConflict = errors.New("identity binding conflict")
var ErrIdentityKeyUnconfirmed = errors.New("identity verification key is unavailable or unconfirmed")

type IdentityBindingKey struct {
	ID     int    `gorm:"primaryKey;autoIncrement:false"`
	Digest string `gorm:"type:varchar(64);not null"`
}

// ConfirmIdentityBindingKey pins the fingerprint key to the database. Legacy
// fingerprints cannot authenticate a key without access to the original IDs.
func ConfirmIdentityBindingKey(digest string, legacyConfirmed bool) error {
	db := DB.Session(&gorm.Session{Logger: logger.Discard})
	var pinned IdentityBindingKey
	err := db.First(&pinned, 1).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		var existing int64
		if err := db.Model(&IdentityBinding{}).Limit(1).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 && !legacyConfirmed {
			// Another instance may have pinned the key since the initial read.
			if err := db.First(&pinned, 1).Error; err != nil {
				return ErrIdentityKeyUnconfirmed
			}
		} else {
			record := IdentityBindingKey{ID: 1, Digest: digest}
			if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(&record).Error; err != nil {
				return sanitizeDBError(err)
			}
			if err := db.First(&pinned, 1).Error; err != nil {
				return err
			}
		}
	} else if err != nil {
		return err
	}
	if subtle.ConstantTimeCompare([]byte(pinned.Digest), []byte(digest)) != 1 {
		return ErrIdentityKeyUnconfirmed
	}
	return nil
}

type IdentityBinding struct {
	Type        string `json:"-" gorm:"type:varchar(16);primaryKey"`
	Fingerprint string `json:"-" gorm:"type:varchar(64);primaryKey"`
	UserID      *int   `json:"-" gorm:"uniqueIndex"`
}

func (record *IdentityVerification) binding() *IdentityBinding {
	switch {
	case record.CreditCodeHash != nil && *record.CreditCodeHash != "":
		return &IdentityBinding{Type: "enterprise", Fingerprint: *record.CreditCodeHash, UserID: &record.UserId}
	case record.IdNumberHash != nil && *record.IdNumberHash != "":
		return &IdentityBinding{Type: "personal", Fingerprint: *record.IdNumberHash, UserID: &record.UserId}
	default:
		return nil
	}
}

func storeIdentityBinding(tx *gorm.DB, binding *IdentityBinding) error {
	if binding == nil {
		return nil
	}
	tx = tx.Session(&gorm.Session{Logger: logger.Discard})
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(binding).Error; err != nil {
		return sanitizeDBError(err)
	}
	var stored IdentityBinding
	err := lockForUpdate(tx).Where("type = ? AND fingerprint = ?", binding.Type, binding.Fingerprint).First(&stored).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrIdentityBindingConflict
	}
	if err != nil {
		return sanitizeDBError(err)
	}
	if binding.UserID == nil && stored.UserID == nil {
		return nil
	}
	if binding.UserID == nil || stored.UserID == nil || *stored.UserID != *binding.UserID {
		return ErrIdentityBindingConflict
	}
	return nil
}

func identityBindingOwner(db *gorm.DB, kind, fingerprint string) (int, error) {
	if fingerprint == "" {
		return 0, nil
	}
	var binding IdentityBinding
	err := db.Session(&gorm.Session{Logger: logger.Discard}).
		Where("type = ? AND fingerprint = ?", kind, fingerprint).First(&binding).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, sanitizeDBError(err)
	}
	if binding.UserID == nil {
		return -1, nil
	}
	return *binding.UserID, nil
}

func MigrateIdentityBindings(db *gorm.DB) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var records []IdentityVerification
		return tx.Where("id_number_hash IS NOT NULL OR credit_code_hash IS NOT NULL").
			FindInBatches(&records, 500, func(_ *gorm.DB, _ int) error {
				for _, record := range records {
					binding := record.binding()
					if binding == nil {
						continue
					}
					var exists int64
					if err := tx.Model(&User{}).Where("id = ?", record.UserId).Count(&exists).Error; err != nil {
						return err
					}
					if exists == 0 {
						binding.UserID = nil
					}
					if err := storeIdentityBinding(tx, binding); err != nil {
						return err
					}
					if exists == 0 {
						if err := tx.Delete(&record).Error; err != nil {
							return err
						}
					}
				}
				return nil
			}).Error
	})
}

func retainDeletedUserIdentity(tx *gorm.DB, userID int) error {
	if err := tx.Model(&IdentityBinding{}).Where("user_id = ?", userID).Update("user_id", nil).Error; err != nil {
		return err
	}
	return tx.Where("user_id = ?", userID).Delete(&IdentityVerification{}).Error
}
