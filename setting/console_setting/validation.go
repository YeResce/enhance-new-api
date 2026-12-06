package console_setting

import (
	"net/url"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/MoeForge/moego/regexp"
	"github.com/QuantumNous/new-api/common"
)

var (
	urlRegex       = regexp.MustCompile(`^https?://(?:(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?|(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?))(?:\:[0-9]{1,5})?(?:/.*)?$`)
	dangerousChars = []string{"<script", "<iframe", "javascript:", "onload=", "onerror=", "onclick="}
	validColors    = map[string]bool{
		"blue": true, "green": true, "cyan": true, "purple": true, "pink": true,
		"red": true, "orange": true, "amber": true, "yellow": true, "lime": true,
		"light-green": true, "teal": true, "light-blue": true, "indigo": true,
		"violet": true, "grey": true, "slate": true,
	}
	slugRegex = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)
)

func parseJSONArray(jsonStr string, formatErrorKey string) ([]map[string]any, error) {
	var list []map[string]any
	if err := common.UnmarshalJsonStr(jsonStr, &list); err != nil {
		return nil, common.NewMessage(formatErrorKey, map[string]any{"error": err.Error()})
	}
	return list, nil
}

func exceedsMaxCharacters(s string, max int) bool {
	return len(utf16.Encode([]rune(s))) > max
}

var notificationLanguageCodes = [...]string{"en", "zhCN", "zhTW", "fr", "ru", "ja", "vi"}

var notificationTypes = map[string]struct{}{
	"info": {}, "success": {}, "warning": {}, "error": {},
}

type NotificationAudience struct {
	AllUsers bool     `json:"all_users"`
	Groups   []string `json:"groups"`
	UserIDs  []int    `json:"user_ids"`
}

type Notification struct {
	ID          string               `json:"id"`
	Type        string               `json:"type"`
	Title       map[string]string    `json:"title"`
	Content     map[string]string    `json:"content"`
	Audience    NotificationAudience `json:"audience"`
	PublishDate string               `json:"publishDate"`
}

func ParseNotifications(settingsStr string) ([]Notification, error) {
	var notifications []Notification
	if err := common.UnmarshalJsonStr(settingsStr, &notifications); err != nil {
		return nil, common.NewMessage("Invalid notifications format: {{error}}", map[string]any{"error": err.Error()})
	}
	if notifications == nil {
		return []Notification{}, nil
	}
	if len(notifications) > 100 {
		return nil, common.NewMessage("Notifications cannot exceed 100 entries")
	}

	seenIDs := make(map[string]struct{}, len(notifications))
	for index := range notifications {
		notification := &notifications[index]
		position := index + 1
		notification.ID = strings.TrimSpace(notification.ID)
		notification.Type = strings.TrimSpace(notification.Type)
		notification.PublishDate = strings.TrimSpace(notification.PublishDate)
		if notification.ID == "" || len(notification.ID) > 128 {
			return nil, common.NewMessage("Notification #{{index}} has an invalid id", map[string]any{"index": position})
		}
		if _, exists := seenIDs[notification.ID]; exists {
			return nil, common.NewMessage("Notification #{{index}} has a duplicate id", map[string]any{"index": position})
		}
		seenIDs[notification.ID] = struct{}{}
		if _, exists := notificationTypes[notification.Type]; !exists {
			return nil, common.NewMessage("Notification #{{index}} has an invalid type value", map[string]any{"index": position})
		}
		if _, err := time.Parse(time.RFC3339, notification.PublishDate); err != nil {
			return nil, common.NewMessage("Notification #{{index}} has an invalid publish date format", map[string]any{"index": position})
		}
		if err := validateNotificationTranslations(notification.Title, position, "title", 200); err != nil {
			return nil, err
		}
		if err := validateNotificationTranslations(notification.Content, position, "content", 5000); err != nil {
			return nil, err
		}
		if len(notification.Audience.Groups) > 50 || len(notification.Audience.UserIDs) > 500 {
			return nil, common.NewMessage("Notification #{{index}} has too many recipients", map[string]any{"index": position})
		}

		seenGroups := make(map[string]struct{}, len(notification.Audience.Groups))
		for groupIndex, group := range notification.Audience.Groups {
			group = strings.TrimSpace(group)
			notification.Audience.Groups[groupIndex] = group
			if group == "" {
				return nil, common.NewMessage("Notification #{{index}} has an empty recipient group", map[string]any{"index": position})
			}
			if _, exists := seenGroups[group]; exists {
				return nil, common.NewMessage("Notification #{{index}} has a duplicate recipient group", map[string]any{"index": position})
			}
			seenGroups[group] = struct{}{}
		}

		seenUserIDs := make(map[int]struct{}, len(notification.Audience.UserIDs))
		for _, userID := range notification.Audience.UserIDs {
			if userID <= 0 {
				return nil, common.NewMessage("Notification #{{index}} has an invalid recipient account", map[string]any{"index": position})
			}
			if _, exists := seenUserIDs[userID]; exists {
				return nil, common.NewMessage("Notification #{{index}} has a duplicate recipient account", map[string]any{"index": position})
			}
			seenUserIDs[userID] = struct{}{}
		}
		if !notification.Audience.AllUsers && len(notification.Audience.Groups) == 0 && len(notification.Audience.UserIDs) == 0 {
			return nil, common.NewMessage("Notification #{{index}} has no recipients", map[string]any{"index": position})
		}
	}
	return notifications, nil
}

func validateNotificationTranslations(translations map[string]string, index int, field string, maximum int) error {
	if len(translations) > len(notificationLanguageCodes) {
		return common.NewMessage("Notification #{{index}} has unsupported {{field}} languages", map[string]any{"index": index, "field": field})
	}
	for language, value := range translations {
		if !slices.Contains(notificationLanguageCodes[:], language) {
			return common.NewMessage("Notification #{{index}} has an unsupported {{field}} language", map[string]any{"index": index, "field": field})
		}
		if exceedsMaxCharacters(value, maximum) {
			return common.NewMessage("Notification #{{index}} {{field}} exceeds the maximum length", map[string]any{"index": index, "field": field})
		}
	}
	if strings.TrimSpace(translations["en"]) == "" {
		return common.NewMessage("Notification #{{index}} requires an English {{field}}", map[string]any{"index": index, "field": field})
	}
	return nil
}

func FilterNotificationsForUser(notifications []Notification, userID int, userGroup string) []Notification {
	matched := make([]Notification, 0, len(notifications))
	for _, notification := range notifications {
		if notification.Audience.AllUsers || slices.Contains(notification.Audience.UserIDs, userID) || slices.Contains(notification.Audience.Groups, userGroup) {
			matched = append(matched, notification)
		}
	}
	sort.SliceStable(matched, func(i, j int) bool {
		first, _ := time.Parse(time.RFC3339, matched[i].PublishDate)
		second, _ := time.Parse(time.RFC3339, matched[j].PublishDate)
		return first.Before(second)
	})
	return matched
}

// itemMessages are the keys of the URL and content checks shared by the
// API info and Uptime Kuma group lists.
type itemMessages struct {
	invalidURL    string
	unparsableURL string
	unsafeContent string
}

var (
	apiInfoMessages = itemMessages{
		invalidURL:    "API info #{{index}} has an invalid URL format",
		unparsableURL: "API info #{{index}} has a URL that cannot be parsed: {{error}}",
		unsafeContent: "API info #{{index}} contains disallowed content",
	}
	groupMessages = itemMessages{
		invalidURL:    "Group #{{index}} has an invalid URL format",
		unparsableURL: "Group #{{index}} has a URL that cannot be parsed: {{error}}",
		unsafeContent: "Group #{{index}} contains disallowed content",
	}
)

func validateURL(urlStr string, index int, messages itemMessages) error {
	if !urlRegex.MatchString(urlStr) {
		return common.NewMessage(messages.invalidURL, map[string]any{"index": index})
	}
	if _, err := url.Parse(urlStr); err != nil {
		return common.NewMessage(messages.unparsableURL, map[string]any{"index": index, "error": err.Error()})
	}
	return nil
}

func checkDangerousContent(content string, index int, messages itemMessages) error {
	lower := strings.ToLower(content)
	for _, d := range dangerousChars {
		if strings.Contains(lower, d) {
			return common.NewMessage(messages.unsafeContent, map[string]any{"index": index})
		}
	}
	return nil
}

func getJSONList(jsonStr string) []map[string]any {
	if jsonStr == "" {
		return []map[string]any{}
	}
	var list []map[string]any
	_ = common.UnmarshalJsonStr(jsonStr, &list)
	return list
}

func ValidateConsoleSettings(settingsStr string, settingType string) error {
	if settingsStr == "" {
		return nil
	}

	switch settingType {
	case "ApiInfo":
		return validateApiInfo(settingsStr)
	case "Announcements":
		return validateAnnouncements(settingsStr)
	case "Notifications":
		_, err := ParseNotifications(settingsStr)
		return err
	case "FAQ":
		return validateFAQ(settingsStr)
	case "UptimeKumaGroups":
		return validateUptimeKumaGroups(settingsStr)
	default:
		return common.NewMessage("Unknown setting type: {{type}}", map[string]any{"type": settingType})
	}
}

func validateApiInfo(apiInfoStr string) error {
	apiInfoList, err := parseJSONArray(apiInfoStr, "Invalid API info format: {{error}}")
	if err != nil {
		return err
	}

	if len(apiInfoList) > 50 {
		return common.NewMessage("API info cannot exceed 50 entries")
	}

	for i, apiInfo := range apiInfoList {
		urlStr, ok := apiInfo["url"].(string)
		if !ok || urlStr == "" {
			return common.NewMessage("API info #{{index}} is missing the URL field", map[string]any{"index": i + 1})
		}
		route, ok := apiInfo["route"].(string)
		if !ok || route == "" {
			return common.NewMessage("API info #{{index}} is missing the route description field", map[string]any{"index": i + 1})
		}
		description, ok := apiInfo["description"].(string)
		if !ok || description == "" {
			return common.NewMessage("API info #{{index}} is missing the description field", map[string]any{"index": i + 1})
		}
		color, ok := apiInfo["color"].(string)
		if !ok || color == "" {
			return common.NewMessage("API info #{{index}} is missing the color field", map[string]any{"index": i + 1})
		}

		if err := validateURL(urlStr, i+1, apiInfoMessages); err != nil {
			return err
		}

		if exceedsMaxCharacters(urlStr, 500) {
			return common.NewMessage("API info #{{index}} URL cannot exceed 500 characters", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(route, 100) {
			return common.NewMessage("API info #{{index}} route description cannot exceed 100 characters", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(description, 200) {
			return common.NewMessage("API info #{{index}} description cannot exceed 200 characters", map[string]any{"index": i + 1})
		}

		if !validColors[color] {
			return common.NewMessage("API info #{{index}} has an invalid color value", map[string]any{"index": i + 1})
		}

		if err := checkDangerousContent(description, i+1, apiInfoMessages); err != nil {
			return err
		}
		if err := checkDangerousContent(route, i+1, apiInfoMessages); err != nil {
			return err
		}
	}
	return nil
}

func GetApiInfo() []map[string]any {
	return getJSONList(GetConsoleSetting().ApiInfo)
}

func validateAnnouncements(announcementsStr string) error {
	list, err := parseJSONArray(announcementsStr, "Invalid announcements format: {{error}}")
	if err != nil {
		return err
	}
	if len(list) > 100 {
		return common.NewMessage("Announcements cannot exceed 100 entries")
	}
	validTypes := map[string]bool{
		"default": true, "ongoing": true, "success": true, "warning": true, "error": true,
	}
	for i, ann := range list {
		content, ok := ann["content"].(string)
		if !ok || content == "" {
			return common.NewMessage("Announcement #{{index}} is missing the content field", map[string]any{"index": i + 1})
		}
		publishDateAny, exists := ann["publishDate"]
		if !exists {
			return common.NewMessage("Announcement #{{index}} is missing the publish date field", map[string]any{"index": i + 1})
		}
		publishDateStr, ok := publishDateAny.(string)
		if !ok || publishDateStr == "" {
			return common.NewMessage("Announcement #{{index}} publish date cannot be empty", map[string]any{"index": i + 1})
		}
		if _, err := time.Parse(time.RFC3339, publishDateStr); err != nil {
			return common.NewMessage("Announcement #{{index}} has an invalid publish date format", map[string]any{"index": i + 1})
		}
		if t, exists := ann["type"]; exists {
			if typeStr, ok := t.(string); ok {
				if !validTypes[typeStr] {
					return common.NewMessage("Announcement #{{index}} has an invalid type value", map[string]any{"index": i + 1})
				}
			}
		}
		if exceedsMaxCharacters(content, 500) {
			return common.NewMessage("Announcement #{{index}} content cannot exceed 500 characters", map[string]any{"index": i + 1})
		}
		if extra, exists := ann["extra"]; exists {
			if extraStr, ok := extra.(string); ok && exceedsMaxCharacters(extraStr, 100) {
				return common.NewMessage("Announcement #{{index}} note cannot exceed 100 characters", map[string]any{"index": i + 1})
			}
		}
	}
	return nil
}

func validateFAQ(faqStr string) error {
	list, err := parseJSONArray(faqStr, "Invalid FAQ format: {{error}}")
	if err != nil {
		return err
	}
	if len(list) > 100 {
		return common.NewMessage("FAQ cannot exceed 100 entries")
	}
	for i, faq := range list {
		question, ok := faq["question"].(string)
		if !ok || question == "" {
			return common.NewMessage("FAQ #{{index}} is missing the question field", map[string]any{"index": i + 1})
		}
		answer, ok := faq["answer"].(string)
		if !ok || answer == "" {
			return common.NewMessage("FAQ #{{index}} is missing the answer field", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(question, 200) {
			return common.NewMessage("FAQ #{{index}} question cannot exceed 200 characters", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(answer, 1000) {
			return common.NewMessage("FAQ #{{index}} answer cannot exceed 1000 characters", map[string]any{"index": i + 1})
		}
	}
	return nil
}

func getPublishTime(item map[string]any) time.Time {
	if v, ok := item["publishDate"]; ok {
		if s, ok2 := v.(string); ok2 {
			if t, err := time.Parse(time.RFC3339, s); err == nil {
				return t
			}
		}
	}
	return time.Time{}
}

func GetAnnouncements() []map[string]any {
	list := getJSONList(GetConsoleSetting().Announcements)
	sort.SliceStable(list, func(i, j int) bool {
		return getPublishTime(list[i]).After(getPublishTime(list[j]))
	})
	return list
}

func GetFAQ() []map[string]any {
	return getJSONList(GetConsoleSetting().FAQ)
}

func validateUptimeKumaGroups(groupsStr string) error {
	groups, err := parseJSONArray(groupsStr, "Invalid Uptime Kuma group settings format: {{error}}")
	if err != nil {
		return err
	}

	if len(groups) > 20 {
		return common.NewMessage("Uptime Kuma groups cannot exceed 20 entries")
	}

	nameSet := make(map[string]bool)

	for i, group := range groups {
		categoryName, ok := group["categoryName"].(string)
		if !ok || categoryName == "" {
			return common.NewMessage("Group #{{index}} is missing the category name field", map[string]any{"index": i + 1})
		}
		if nameSet[categoryName] {
			return common.NewMessage("Group #{{index}} category name duplicates another group", map[string]any{"index": i + 1})
		}
		nameSet[categoryName] = true
		urlStr, ok := group["url"].(string)
		if !ok || urlStr == "" {
			return common.NewMessage("Group #{{index}} is missing the URL field", map[string]any{"index": i + 1})
		}
		slug, ok := group["slug"].(string)
		if !ok || slug == "" {
			return common.NewMessage("Group #{{index}} is missing the slug field", map[string]any{"index": i + 1})
		}
		description, ok := group["description"].(string)
		if !ok {
			description = ""
		}

		if err := validateURL(urlStr, i+1, groupMessages); err != nil {
			return err
		}

		if exceedsMaxCharacters(categoryName, 50) {
			return common.NewMessage("Group #{{index}} category name cannot exceed 50 characters", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(urlStr, 500) {
			return common.NewMessage("Group #{{index}} URL cannot exceed 500 characters", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(slug, 100) {
			return common.NewMessage("Group #{{index}} slug cannot exceed 100 characters", map[string]any{"index": i + 1})
		}
		if exceedsMaxCharacters(description, 200) {
			return common.NewMessage("Group #{{index}} description cannot exceed 200 characters", map[string]any{"index": i + 1})
		}

		if !slugRegex.MatchString(slug) {
			return common.NewMessage("Group #{{index}} slug can only contain letters, numbers, underscores and hyphens", map[string]any{"index": i + 1})
		}

		if err := checkDangerousContent(description, i+1, groupMessages); err != nil {
			return err
		}
		if err := checkDangerousContent(categoryName, i+1, groupMessages); err != nil {
			return err
		}
	}
	return nil
}

func GetUptimeKumaGroups() []map[string]any {
	return getJSONList(GetConsoleSetting().UptimeKumaGroups)
}
