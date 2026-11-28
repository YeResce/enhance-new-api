package dto

type Notify struct {
	Type    string `json:"type"`
	Title   string `json:"title"`
	Content string `json:"content"`
	Values  []any  `json:"values"`
}

const ContentValueParam = "{{value}}"

const (
	NotifyTypeQuotaExceed   = "quota_exceed"
	NotifyTypeChannelUpdate = "channel_update"
	NotifyTypeChannelTest   = "channel_test"

	// Team subscription notifications (TEAM_SUBSCRIPTION_PLAN.md §11.1).
	NotifyTypeTeamInvitation = "team_invitation"
	NotifyTypeTeamJoined     = "team_joined"
	NotifyTypeTeamSeatLocked = "team_seat_locked"
	NotifyTypeTeamPurchase   = "team_purchase"
	NotifyTypeTeamExpiring   = "team_expiring"
)

func NewNotify(t string, title string, content string, values []any) Notify {
	return Notify{
		Type:    t,
		Title:   title,
		Content: content,
		Values:  values,
	}
}
