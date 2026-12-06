package model

import (
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrAccountRestrictionConflict = errors.New("account restriction changed")

type AccountBan struct {
	ID           int64  `json:"id" gorm:"primaryKey"`
	UserID       int    `json:"-" gorm:"not null;index"`
	Reason       string `json:"reason" gorm:"type:text;not null"`
	TicketID     *int64 `json:"ticket_id,omitempty" gorm:"uniqueIndex"`
	Decision     string `json:"decision,omitempty" gorm:"type:varchar(16)"`
	DecisionNote string `json:"decision_note,omitempty" gorm:"type:text"`
	ReleasedAt   int64  `json:"-" gorm:"not null;default:0"`
}

type IdentityVerificationRequest struct {
	ID         int64  `json:"id" gorm:"primaryKey"`
	ActorID    int    `json:"-" gorm:"not null;uniqueIndex:idx_identity_request_submission"`
	TargetID   int    `json:"-" gorm:"not null;uniqueIndex:idx_identity_request_submission"`
	Submission string `json:"-" gorm:"type:varchar(36);not null;uniqueIndex:idx_identity_request_submission"`
	Affected   int64  `json:"affected" gorm:"not null;default:0"`
	CreatedAt  int64  `json:"-" gorm:"autoCreateTime"`
}

func ReadAccountAccess(userID int) (User, error) {
	return ReadAccountAccessWithTx(DB, userID)
}

func ReadAccountAccessWithTx(db *gorm.DB, userID int) (User, error) {
	var user User
	err := db.Select("id", "status", "account_access_version", "active_ban_id", "require_identity_id", "independent_billing_active").First(&user, userID).Error
	return user, err
}

func LockAccountAccess(tx *gorm.DB, userID int) (User, error) {
	return ReadAccountAccessWithTx(lockForUpdate(tx), userID)
}

func (user User) AccountAccessAllowed() bool {
	return user.Status == common.UserStatusEnabled && !user.AccountRestricted()
}

func CompletePersonalIdentity(tx *gorm.DB, user User) error {
	if user.RequireIdentityID == 0 {
		return nil
	}
	result := tx.Model(&User{}).Where("id = ? AND require_identity_id = ? AND account_access_version = ?", user.Id, user.RequireIdentityID, user.AccountAccessVersion).
		Updates(map[string]any{
			"require_identity_id":    0,
			"account_access_version": gorm.Expr("account_access_version + ?", boolToIdentityFlag(user.ActiveBanID == 0)),
		})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrAccountRestrictionConflict
	}
	return nil
}

func (user User) AccountRestricted() bool {
	return user.ActiveBanID != 0 || user.RequireIdentityID != 0
}

func identityRequestTargets(db *gorm.DB) *gorm.DB {
	enterprise := db.Session(&gorm.Session{NewDB: true}).Model(&IdentityBinding{}).
		Select("1").Where("type = ?", "enterprise").
		Where(clause.Eq{Column: "user_id", Value: clause.Column{Table: db.NamingStrategy.TableName("User"), Name: "id"}})
	return db.Model(&User{}).Where("role = ?", common.RoleCommonUser).
		Where("NOT EXISTS (?)", enterprise)
}

func CountIdentityVerificationTargets() (int64, error) {
	var count int64
	err := identityRequestTargets(DB).Where("status = ?", common.UserStatusEnabled).Count(&count).Error
	return count, err
}

func FindIdentityRequirement(actorID, targetID int, submission string) (IdentityVerificationRequest, error) {
	var request IdentityVerificationRequest
	err := DB.Where("actor_id = ? AND target_id = ? AND submission = ?", actorID, targetID, submission).First(&request).Error
	return request, err
}

func CancelPersonalIdentityRequirement(userID, actorRole int, requestID int64) error {
	if requestID <= 0 {
		return ErrAccountRestrictionConflict
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockManagedAccount(tx, userID, actorRole)
		if err != nil {
			return err
		}
		result := tx.Model(&User{}).
			Where("id = ? AND role = ? AND require_identity_id = ? AND identity_verified = ?", user.Id, common.RoleCommonUser, requestID, IdentityStatusUnverified).
			Updates(map[string]any{
				"require_identity_id":    0,
				"account_access_version": gorm.Expr("account_access_version + ?", boolToIdentityFlag(user.ActiveBanID == 0)),
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrAccountRestrictionConflict
		}
		return nil
	})
}

func ResetEnterpriseIdentity(userID, actorRole int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		if _, err := lockManagedAccount(tx, userID, actorRole); err != nil {
			return err
		}
		var binding IdentityBinding
		if err := tx.Where("user_id = ? AND type = ?", userID, "enterprise").First(&binding).Error; err != nil {
			return err
		}
		return ResetIdentityVerificationWithTx(tx, userID)
	})
}

func RequirePersonalIdentity(actorID, actorRole, targetID int, submission string) (IdentityVerificationRequest, error) {
	request := IdentityVerificationRequest{ActorID: actorID, TargetID: targetID, Submission: submission}
	err := DB.Transaction(func(tx *gorm.DB) error {
		result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&request)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 || request.ID == 0 {
			return lockForUpdate(tx).Where("actor_id = ? AND target_id = ? AND submission = ?", actorID, targetID, submission).First(&request).Error
		}
		var candidates []int
		if targetID != 0 {
			if _, err := lockManagedAccount(tx, targetID, actorRole); err != nil {
				return err
			}
			candidates = []int{targetID}
		} else {
			if actorRole != common.RoleRootUser {
				return ErrAccountRestrictionConflict
			}
			// Serialize with first-time enterprise verification before evaluating
			// the binding subquery. Locking the update alone can use an older snapshot.
			if err := lockForUpdate(tx).Model(&User{}).
				Where("role = ? AND status = ?", common.RoleCommonUser, common.UserStatusEnabled).
				Order("id").Pluck("id", &candidates).Error; err != nil {
				return err
			}
		}
		for ids := range slices.Chunk(candidates, 500) {
			result = identityRequestTargets(tx).Where("id IN ?", ids).Updates(map[string]any{
				"require_identity_id":    request.ID,
				"account_access_version": gorm.Expr("account_access_version + 1"),
			})
			if result.Error != nil {
				return result.Error
			}
			request.Affected += result.RowsAffected
		}
		if targetID != 0 && request.Affected == 0 {
			return ErrAccountRestrictionConflict
		}
		return tx.Model(&request).Update("affected", request.Affected).Error
	})
	return request, err
}

func lockManagedAccount(tx *gorm.DB, userID, actorRole int) (*User, error) {
	var user User
	if err := lockForUpdate(tx).Select("id", "role", "status", "active_ban_id", "require_identity_id").First(&user, userID).Error; err != nil {
		return nil, err
	}
	if actorRole < common.RoleAdminUser || actorRole <= user.Role {
		return nil, ErrAccountRestrictionConflict
	}
	return &user, nil
}

func BanAccount(userID, actorRole int, reason string) (AccountBan, error) {
	ban := AccountBan{UserID: userID, Reason: strings.TrimSpace(reason)}
	if ban.Reason == "" || utf8.RuneCountInString(ban.Reason) > 1000 {
		return ban, ErrSupportTicketInvalid
	}
	err := DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockManagedAccount(tx, userID, actorRole)
		if err != nil {
			return err
		}
		if user.ActiveBanID != 0 {
			return ErrAccountRestrictionConflict
		}
		if err := tx.Create(&ban).Error; err != nil {
			return err
		}
		return tx.Model(&User{}).Where("id = ?", userID).Updates(map[string]any{
			"status": common.UserStatusEnabled, "active_ban_id": ban.ID,
			"account_access_version": gorm.Expr("account_access_version + 1"),
		}).Error
	})
	return ban, err
}

func ReleaseAccountBan(userID, actorRole int, banID int64) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		user, err := lockManagedAccount(tx, userID, actorRole)
		if err != nil {
			return err
		}
		return releaseAccountBan(tx, user, banID)
	})
}

func releaseAccountBan(tx *gorm.DB, user *User, banID int64) error {
	if banID == 0 || user.ActiveBanID != banID {
		return ErrAccountRestrictionConflict
	}
	if err := tx.Model(&AccountBan{}).Where("id = ? AND user_id = ?", banID, user.Id).
		Update("released_at", common.GetTimestamp()).Error; err != nil {
		return err
	}
	return tx.Model(&User{}).Where("id = ? AND active_ban_id = ?", user.Id, banID).Updates(map[string]any{
		"active_ban_id": 0, "account_access_version": gorm.Expr("account_access_version + ?", boolToIdentityFlag(user.RequireIdentityID == 0)),
	}).Error
}

func GetAccountBan(userID int, banID int64) (*AccountBan, error) {
	var ban AccountBan
	err := DB.Where("id = ? AND user_id = ?", banID, userID).First(&ban).Error
	return &ban, err
}

func GetAppealByTicket(ticketID int64) (*AccountBan, error) {
	var ban AccountBan
	err := DB.Where("ticket_id = ?", ticketID).First(&ban).Error
	return &ban, err
}

func WithCurrentAccountAppeal(userID int, accessVersion, ticketID int64, action func(*gorm.DB, int64) error) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		access, err := LockAccountAccess(tx, userID)
		if err != nil {
			return err
		}
		if access.Status != common.UserStatusEnabled || access.ActiveBanID == 0 || access.AccountAccessVersion != accessVersion {
			return ErrAccountRestrictionConflict
		}
		var ban AccountBan
		if err := tx.Where("id = ? AND user_id = ?", access.ActiveBanID, userID).First(&ban).Error; err != nil {
			return err
		}
		if ban.TicketID == nil || (ticketID != 0 && *ban.TicketID != ticketID) {
			return ErrSupportTicketNotFound
		}
		return action(tx, *ban.TicketID)
	})
}

func CreateAccountAppeal(userID, role int, banID, accessVersion int64, subject, body string) (int64, error) {
	var ticketID int64
	err := DB.Transaction(func(tx *gorm.DB) error {
		user, err := LockAccountAccess(tx, userID)
		if err != nil {
			return err
		}
		if banID == 0 || user.ActiveBanID != banID || user.AccountAccessVersion != accessVersion || user.Status != common.UserStatusEnabled {
			return ErrAccountRestrictionConflict
		}
		var ban AccountBan
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", banID, userID).First(&ban).Error; err != nil {
			return err
		}
		if ban.TicketID != nil {
			ticketID = *ban.TicketID
			return nil
		}
		ticket, err := CreateSupportTicket(tx, userID, role, CreateSupportTicketRequest{
			Subject: subject, Body: body, Category: SupportTicketCategoryAccount, Priority: SupportTicketPriorityNormal,
		})
		if err != nil {
			return err
		}
		ticketID = ticket.ID
		return tx.Model(&ban).Update("ticket_id", ticketID).Error
	})
	return ticketID, err
}

func DecideAccountAppeal(actorID, actorRole int, ticketID int64, decision, note string) error {
	note = strings.TrimSpace(note)
	if note == "" || !validSupportTicketBody(note) || (decision != "approved" && decision != "rejected") {
		return ErrSupportTicketInvalid
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		var ban AccountBan
		if err := tx.Where("ticket_id = ?", ticketID).First(&ban).Error; err != nil {
			return err
		}
		user, err := lockManagedAccount(tx, ban.UserID, actorRole)
		if err != nil {
			return err
		}
		if user.ActiveBanID != ban.ID {
			return ErrAccountRestrictionConflict
		}
		result := tx.Model(&ban).Where("decision IS NULL OR decision = ?", "").Updates(map[string]any{
			"decision": decision, "decision_note": note,
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrAccountRestrictionConflict
		}
		if err := AddSupportTicketMessage(tx, ticketID, actorID, actorRole, true, SupportTicketVisibilityPublic, note); err != nil {
			return err
		}
		if err := tx.Model(&SupportTicket{}).Where("id = ?", ticketID).Update("status", SupportTicketStatusResolved).Error; err != nil {
			return err
		}
		if decision == "approved" {
			return releaseAccountBan(tx, user, ban.ID)
		}
		return nil
	})
}
