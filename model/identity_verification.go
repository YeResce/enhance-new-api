package model

import (
	"errors"

	"gorm.io/gorm"
)

const (
	IdentityStatusUnverified = 0
	IdentityStatusVerified   = 1
)

// IdentityVerification is the per-user result of two-element real-name
// verification (name + mainland China ID number). The plaintext ID number is
// never stored: only a keyed hash for duplicate detection and a masked display
// value are kept.
type IdentityVerification struct {
	Id                   int     `json:"id" gorm:"primaryKey"`
	UserId               int     `json:"user_id" gorm:"uniqueIndex;not null"`
	VerificationType     string  `json:"verification_type" gorm:"type:varchar(16);not null;default:''"`
	Status               int     `json:"status" gorm:"type:int;not null;default:0"`
	NameMasked           string  `json:"name_masked" gorm:"type:varchar(64)"`
	IdNumberMasked       string  `json:"id_number_masked" gorm:"type:varchar(32)"`
	IdNumberHash         *string `json:"-" gorm:"type:varchar(64);uniqueIndex"`
	EnterpriseNameMasked string  `json:"enterprise_name_masked" gorm:"type:varchar(128)"`
	CreditCodeMasked     string  `json:"credit_code_masked" gorm:"type:varchar(32)"`
	CreditCodeHash       *string `json:"-" gorm:"type:varchar(64);uniqueIndex"`
	Provider             string  `json:"provider" gorm:"type:varchar(64)"`
	RequestId            string  `json:"request_id" gorm:"type:varchar(64)"`
	VerifiedAt           int64   `json:"verified_at" gorm:"type:bigint;not null;default:0"`
	AttemptCount         int     `json:"-" gorm:"type:int;not null;default:0"`
	AttemptWindowStart   int64   `json:"-" gorm:"type:bigint;not null;default:0"`
	FailureCount         int     `json:"-" gorm:"type:int;not null;default:0"`
	LockedUntil          int64   `json:"-" gorm:"type:bigint;not null;default:0"`
	CreatedAt            int64   `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt            int64   `json:"updated_at" gorm:"autoUpdateTime"`
}

// IdentityVerificationSummary is the masked projection of a verification row.
// It is the only verification data returned to the web console.
type IdentityVerificationSummary struct {
	Verified             bool   `json:"verified"`
	Type                 string `json:"verification_type"`
	NameMasked           string `json:"name_masked"`
	IdNumberMasked       string `json:"id_number_masked"`
	EnterpriseNameMasked string `json:"enterprise_name_masked"`
	CreditCodeMasked     string `json:"credit_code_masked"`
	VerifiedAt           int64  `json:"verified_at"`
	Provider             string `json:"provider"`
}

func (record *IdentityVerification) Summary() *IdentityVerificationSummary {
	if record == nil {
		return nil
	}
	return &IdentityVerificationSummary{
		Verified:             record.Status == IdentityStatusVerified,
		Type:                 record.VerificationType,
		NameMasked:           record.NameMasked,
		IdNumberMasked:       record.IdNumberMasked,
		EnterpriseNameMasked: record.EnterpriseNameMasked,
		CreditCodeMasked:     record.CreditCodeMasked,
		VerifiedAt:           record.VerifiedAt,
		Provider:             record.Provider,
	}
}

// GetIdentityVerificationSummary returns the masked projection for a user, or
// nil when the user never attempted verification.
func GetIdentityVerificationSummary(userId int) (*IdentityVerificationSummary, error) {
	record, err := GetIdentityVerification(userId)
	if err != nil || record == nil {
		return nil, err
	}
	return record.Summary(), nil
}

// CreateVerifiedIdentityWithTx stores a verification row created together with
// a new account and marks the new user as verified in the same transaction.
func CreateVerifiedIdentityWithTx(tx *gorm.DB, record *IdentityVerification) error {
	record.Status = IdentityStatusVerified
	if err := tx.Create(record).Error; err != nil {
		return err
	}
	return tx.Model(&User{}).Where("id = ?", record.UserId).Update("identity_verified", IdentityStatusVerified).Error
}

// GetIdentityVerification returns the stored verification row of a user, or nil
// when the user never attempted verification.
func GetIdentityVerification(userId int) (*IdentityVerification, error) {
	if userId <= 0 {
		return nil, nil
	}
	var record IdentityVerification
	err := DB.Where("user_id = ?", userId).First(&record).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &record, nil
}

// CreditCodeLinkOwner returns the user that already verified creditCodeHash, or 0.
func CreditCodeLinkOwner(creditCodeHash string) (int, error) {
	return creditCodeLinkOwner(DB, creditCodeHash)
}

// CreditCodeLinkOwnerWithTx is the transaction-scoped variant.
func CreditCodeLinkOwnerWithTx(tx *gorm.DB, creditCodeHash string) (int, error) {
	return creditCodeLinkOwner(tx, creditCodeHash)
}

func creditCodeLinkOwner(db *gorm.DB, creditCodeHash string) (int, error) {
	if creditCodeHash == "" {
		return 0, nil
	}
	var record IdentityVerification
	err := db.Select("user_id").Where("credit_code_hash = ?", creditCodeHash).First(&record).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return record.UserId, nil
}

// EnsureIdentityVerificationWithTx returns the user's verification row locked
// for update, creating it when the user has never attempted verification. The
// owning user row is locked first so concurrent first attempts serialize
// instead of racing on the unique user index.
func EnsureIdentityVerificationWithTx(tx *gorm.DB, userId int) (*IdentityVerification, error) {
	if err := lockForUpdate(tx).Select("id").First(&User{}, userId).Error; err != nil {
		return nil, err
	}
	var record IdentityVerification
	err := lockForUpdate(tx).Where("user_id = ?", userId).First(&record).Error
	if err == nil {
		return &record, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	record = IdentityVerification{UserId: userId}
	if createErr := tx.Create(&record).Error; createErr != nil {
		if err := lockForUpdate(tx).Where("user_id = ?", userId).First(&record).Error; err != nil {
			return nil, createErr
		}
		return &record, nil
	}
	return &record, nil
}

// IdentityHashLinkOwner returns the user that already verified idHash, or 0.
func IdentityHashLinkOwner(idHash string) (int, error) {
	return identityHashLinkOwner(DB, idHash)
}

// IdentityHashLinkOwnerWithTx is the transaction-scoped variant used when the
// caller must keep the duplicate check on the same connection as the write.
func IdentityHashLinkOwnerWithTx(tx *gorm.DB, idHash string) (int, error) {
	return identityHashLinkOwner(tx, idHash)
}

func identityHashLinkOwner(db *gorm.DB, idHash string) (int, error) {
	if idHash == "" {
		return 0, nil
	}
	var record IdentityVerification
	err := db.Select("user_id").Where("id_number_hash = ?", idHash).First(&record).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return record.UserId, nil
}

// SaveIdentityVerificationWithTx persists the verification row and keeps the
// denormalized users.identity_verified flag in step.
func SaveIdentityVerificationWithTx(tx *gorm.DB, record *IdentityVerification, verified bool) error {
	if verified {
		record.Status = IdentityStatusVerified
	}
	if err := tx.Save(record).Error; err != nil {
		return err
	}
	return tx.Model(&User{}).Where("id = ?", record.UserId).Update("identity_verified", boolToIdentityFlag(verified)).Error
}

// ResetIdentityVerificationWithTx deletes the verification row and clears the
// user's verified flag. The ID number becomes available for a fresh
// verification afterwards.
func ResetIdentityVerificationWithTx(tx *gorm.DB, userId int) error {
	if err := tx.Where("user_id = ?", userId).Delete(&IdentityVerification{}).Error; err != nil {
		return err
	}
	return tx.Model(&User{}).Where("id = ?", userId).Update("identity_verified", IdentityStatusUnverified).Error
}

func boolToIdentityFlag(verified bool) int {
	if verified {
		return IdentityStatusVerified
	}
	return IdentityStatusUnverified
}
