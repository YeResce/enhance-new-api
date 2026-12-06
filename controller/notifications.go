package controller

import (
	"net/http"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/console_setting"

	"github.com/gin-gonic/gin"
)

type PublicNotification struct {
	ID          string            `json:"id"`
	Type        string            `json:"type"`
	Title       map[string]string `json:"title"`
	Content     map[string]string `json:"content"`
	PublishDate string            `json:"publishDate"`
}

func GetCurrentUserNotifications(c *gin.Context) {
	userID := c.GetInt("id")
	if userID <= 0 {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
			"success": false,
			"message": "Unauthorized",
		})
		return
	}

	common.OptionMapRWMutex.RLock()
	enabledRaw := common.OptionMap["console_setting.notifications_enabled"]
	notificationsRaw := common.OptionMap["console_setting.notifications"]
	common.OptionMapRWMutex.RUnlock()

	enabled, _ := strconv.ParseBool(enabledRaw)
	if !enabled {
		common.ApiSuccess(c, []PublicNotification{})
		return
	}

	notifications, err := console_setting.ParseNotifications(notificationsRaw)
	if err != nil {
		common.ApiSuccess(c, []PublicNotification{})
		return
	}
	userGroup, err := model.GetUserGroup(userID, true)
	if err != nil {
		common.ApiErrorStatus(c, http.StatusInternalServerError, err)
		return
	}

	matched := console_setting.FilterNotificationsForUser(notifications, userID, userGroup)
	result := make([]PublicNotification, 0, len(matched))
	for _, notification := range matched {
		result = append(result, PublicNotification{
			ID:          notification.ID,
			Type:        notification.Type,
			Title:       notification.Title,
			Content:     notification.Content,
			PublishDate: notification.PublishDate,
		})
	}
	common.ApiSuccess(c, result)
}
