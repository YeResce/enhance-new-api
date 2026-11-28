package model

import (
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// TeamAuditLog records privileged team operations (§12). It must never
// contain keys, payment credentials or passwords.
type TeamAuditLog struct {
	Id     int `json:"id"`
	TeamId int `json:"team_id" gorm:"index"`

	ActorId int `json:"actor_id" gorm:"index"`

	Action string `json:"action" gorm:"type:varchar(128);not null"`

	TargetType string `json:"target_type" gorm:"type:varchar(64);default:''"`
	TargetId   int    `json:"target_id" gorm:"default:0"`

	Detail    string `json:"detail" gorm:"type:text"`
	CreatedAt int64  `json:"created_at" gorm:"bigint"`
}

func (l *TeamAuditLog) BeforeCreate(tx *gorm.DB) error {
	if l.CreatedAt == 0 {
		l.CreatedAt = common.GetTimestamp()
	}
	return nil
}

// InsertTeamAuditLog writes one audit entry; failures are logged but never
// break the surrounding business transaction when called outside it.
func InsertTeamAuditLog(entry *TeamAuditLog) {
	if entry == nil || entry.TeamId <= 0 || entry.Action == "" {
		return
	}
	if err := DB.Create(entry).Error; err != nil {
		common.SysError(common.LogText("failed to write team audit log: %s", err.Error()))
	}
}

// InsertTeamAuditLogTx writes one audit entry inside the caller's transaction.
func InsertTeamAuditLogTx(tx *gorm.DB, entry *TeamAuditLog) error {
	if tx == nil {
		InsertTeamAuditLog(entry)
		return nil
	}
	if entry == nil || entry.TeamId <= 0 || entry.Action == "" {
		return nil
	}
	return tx.Create(entry).Error
}

func ListTeamAuditLogs(teamId int, startIdx int, num int) ([]*TeamAuditLog, int64, error) {
	var logs []*TeamAuditLog
	var total int64
	if err := DB.Model(&TeamAuditLog{}).Where("team_id = ?", teamId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := DB.Where("team_id = ?", teamId).Order("id desc").Limit(num).Offset(startIdx).Find(&logs).Error
	return logs, total, err
}
