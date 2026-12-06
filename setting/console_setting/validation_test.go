package console_setting

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func validNotification() Notification {
	return Notification{
		ID:          "maintenance",
		Type:        "info",
		Title:       map[string]string{"en": "Scheduled maintenance"},
		Content:     map[string]string{"en": "The service will be unavailable."},
		Audience:    NotificationAudience{AllUsers: true},
		PublishDate: "2026-12-01T12:00:00Z",
	}
}

func marshalNotifications(t *testing.T, notifications []Notification) string {
	t.Helper()

	data, err := common.Marshal(notifications)
	require.NoError(t, err)
	return string(data)
}

func TestParseNotificationsValidatesContentAndRecipients(t *testing.T) {
	t.Run("accepts supported translations and recipient sets", func(t *testing.T) {
		notification := validNotification()
		notification.Title["zhCN"] = "维护通知"
		notification.Content["fr"] = "Une maintenance est prévue."
		notification.Audience = NotificationAudience{
			Groups:  []string{" vip "},
			UserIDs: []int{23},
		}

		parsed, err := ParseNotifications(marshalNotifications(t, []Notification{notification}))
		require.NoError(t, err)
		assert.Equal(t, []string{"vip"}, parsed[0].Audience.Groups)
	})

	tests := []struct {
		name   string
		update func(*Notification)
	}{
		{
			name: "invalid type",
			update: func(notification *Notification) {
				notification.Type = "danger"
			},
		},
		{
			name: "missing English title",
			update: func(notification *Notification) {
				delete(notification.Title, "en")
			},
		},
		{
			name: "blank English content",
			update: func(notification *Notification) {
				notification.Content["en"] = "  "
			},
		},
		{
			name: "unsupported translation language",
			update: func(notification *Notification) {
				notification.Title["de"] = "Wartung"
			},
		},
		{
			name: "invalid publication date",
			update: func(notification *Notification) {
				notification.PublishDate = "tomorrow"
			},
		},
		{
			name: "no recipients",
			update: func(notification *Notification) {
				notification.Audience = NotificationAudience{}
			},
		},
		{
			name: "duplicate recipient group",
			update: func(notification *Notification) {
				notification.Audience = NotificationAudience{Groups: []string{"vip", "vip"}}
			},
		},
		{
			name: "duplicate recipient account",
			update: func(notification *Notification) {
				notification.Audience = NotificationAudience{UserIDs: []int{23, 23}}
			},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			notification := validNotification()
			test.update(&notification)
			_, err := ParseNotifications(marshalNotifications(t, []Notification{notification}))
			assert.Error(t, err)
		})
	}
}

func TestFilterNotificationsForUserUnionsAudiencesAndSorts(t *testing.T) {
	notifications := []Notification{
		{ID: "all", PublishDate: "2026-12-04T00:00:00Z", Audience: NotificationAudience{AllUsers: true}},
		{ID: "group", PublishDate: "2026-12-02T00:00:00Z", Audience: NotificationAudience{Groups: []string{"vip"}}},
		{ID: "account", PublishDate: "2026-12-03T00:00:00Z", Audience: NotificationAudience{UserIDs: []int{2}}},
		{ID: "union", PublishDate: "2026-12-01T00:00:00Z", Audience: NotificationAudience{Groups: []string{"vip"}, UserIDs: []int{2}}},
	}

	for _, test := range []struct {
		name      string
		userID    int
		userGroup string
		want      []string
	}{
		{name: "group member", userID: 1, userGroup: "vip", want: []string{"union", "group", "all"}},
		{name: "selected account", userID: 2, userGroup: "default", want: []string{"union", "account", "all"}},
		{name: "unrelated account", userID: 3, userGroup: "default", want: []string{"all"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			matched := FilterNotificationsForUser(notifications, test.userID, test.userGroup)
			ids := make([]string, 0, len(matched))
			for _, notification := range matched {
				ids = append(ids, notification.ID)
			}
			assert.Equal(t, test.want, ids)
		})
	}
}
