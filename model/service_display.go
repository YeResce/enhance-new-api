package model

import (
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const (
	ServiceDisplayModePreset         = "preset"
	ServiceDisplayModePresetCustom   = "preset_custom"
	ServiceDisplayModeCustomTemplate = "custom_template"
)

type ServiceDisplayBlock struct {
	Type  string `json:"type"`
	Field string `json:"field,omitempty"`
}

type ServiceDisplayConfig struct {
	Mode                string                `json:"mode"`
	Style               string                `json:"style"`
	Theme               string                `json:"theme"`
	Popular             bool                  `json:"popular,omitempty"`
	UsageReferencePrice float64               `json:"usage_reference_price,omitempty"`
	Description         string                `json:"description"`
	Badge               string                `json:"badge"`
	Highlights          []string              `json:"highlights"`
	Fields              []string              `json:"fields"`
	Blocks              []ServiceDisplayBlock `json:"blocks"`
}

const SubscriptionMarketingDisplayOptionKey = "subscription.marketing_display"

const (
	SubscriptionMarketingSavings    = "savings"
	SubscriptionMarketingHighlights = "highlights"
)

type SubscriptionMarketingDisplayConfig struct {
	Enabled bool     `json:"enabled"`
	Modules []string `json:"modules"`
}

func DefaultSubscriptionMarketingDisplayConfig() SubscriptionMarketingDisplayConfig {
	return SubscriptionMarketingDisplayConfig{
		Enabled: true,
		Modules: []string{SubscriptionMarketingSavings, SubscriptionMarketingHighlights},
	}
}

func DefaultSubscriptionMarketingDisplayConfigJSON() string {
	data, _ := common.Marshal(DefaultSubscriptionMarketingDisplayConfig())
	return string(data)
}

func CanonicalSubscriptionMarketingDisplayConfigJSON(raw string) (string, error) {
	if len(raw) > 1024 {
		return "", common.NewMessage("Subscription marketing display configuration is too large")
	}
	var config SubscriptionMarketingDisplayConfig
	if err := common.UnmarshalJsonStr(raw, &config); err != nil || config.Modules == nil {
		return "", common.NewMessage("Subscription marketing display configuration must be valid JSON")
	}
	seen := make(map[string]struct{}, len(config.Modules))
	for _, module := range config.Modules {
		if module != SubscriptionMarketingSavings && module != SubscriptionMarketingHighlights {
			return "", common.NewMessage("Subscription marketing display module is invalid")
		}
		if _, exists := seen[module]; exists {
			return "", common.NewMessage("Subscription marketing display modules cannot be repeated")
		}
		seen[module] = struct{}{}
	}
	data, err := common.Marshal(config)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func ParseSubscriptionMarketingDisplayConfig(raw string) SubscriptionMarketingDisplayConfig {
	config := DefaultSubscriptionMarketingDisplayConfig()
	if raw == "" {
		return config
	}
	var parsed SubscriptionMarketingDisplayConfig
	canonical, err := CanonicalSubscriptionMarketingDisplayConfigJSON(raw)
	if err != nil || common.UnmarshalJsonStr(canonical, &parsed) != nil {
		return config
	}
	return parsed
}

const (
	ServiceDisplayPersonal = "personal"
	ServiceDisplayTeam     = "team"
)

var serviceDisplayFields = map[string][]string{
	ServiceDisplayPersonal: {"quota", "duration", "reset_period"},
	ServiceDisplayTeam:     {"quota_per_seat", "duration_months", "min_seats", "max_seats", "shared_pool"},
}

func DefaultServiceDisplayConfig(kind string) ServiceDisplayConfig {
	fields := append([]string(nil), serviceDisplayFields[kind]...)
	return ServiceDisplayConfig{
		Mode:       ServiceDisplayModePreset,
		Style:      "standard",
		Theme:      "default",
		Highlights: []string{},
		Fields:     fields,
		Blocks: []ServiceDisplayBlock{
			{Type: "title"},
			{Type: "description"},
			{Type: "badge"},
			{Type: "highlights"},
			{Type: "fields"},
		},
	}
}

func DefaultServiceDisplayConfigJSON(kind string) string {
	data, _ := common.Marshal(DefaultServiceDisplayConfig(kind))
	return string(data)
}

// CanonicalServiceDisplayConfigJSON validates and normalizes the bounded
// display configuration before it is persisted.
func CanonicalServiceDisplayConfigJSON(raw, kind string) (string, error) {
	if raw == "" {
		return DefaultServiceDisplayConfigJSON(kind), nil
	}
	if err := ValidateServiceDisplayConfig(raw, kind); err != nil {
		return "", err
	}
	var config ServiceDisplayConfig
	if err := common.UnmarshalJsonStr(raw, &config); err != nil {
		return "", common.NewMessage("Service display configuration must be valid JSON")
	}
	config.Description = strings.TrimSpace(config.Description)
	config.Badge = strings.TrimSpace(config.Badge)
	for i := range config.Highlights {
		config.Highlights[i] = strings.TrimSpace(config.Highlights[i])
	}
	data, err := common.Marshal(config)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func ValidateServiceDisplayConfig(raw, kind string) error {
	fields, ok := serviceDisplayFields[kind]
	if !ok {
		return errors.New("unknown service display kind")
	}
	if len(raw) > 8192 {
		return common.NewMessage("Service display configuration is too large")
	}
	if raw == "" {
		return nil
	}
	var config ServiceDisplayConfig
	if err := common.UnmarshalJsonStr(raw, &config); err != nil {
		return common.NewMessage("Service display configuration must be valid JSON")
	}
	if config.Mode != ServiceDisplayModePreset &&
		config.Mode != ServiceDisplayModePresetCustom &&
		config.Mode != ServiceDisplayModeCustomTemplate {
		return common.NewMessage("Service display mode is invalid")
	}
	if config.Style != "standard" && config.Style != "compact" && config.Style != "recommended" {
		return common.NewMessage("Service display style is invalid")
	}
	if config.Theme != "default" && config.Theme != "green" && config.Theme != "coral" {
		return common.NewMessage("Service display theme is invalid")
	}
	if utf8.RuneCountInString(config.Description) > 500 ||
		utf8.RuneCountInString(config.Badge) > 32 ||
		len(config.Highlights) > 8 ||
		config.UsageReferencePrice < 0 || config.UsageReferencePrice > 999999999 {
		return common.NewMessage("Service display content exceeds the allowed length")
	}
	seenHighlights := make(map[string]struct{}, len(config.Highlights))
	for _, highlight := range config.Highlights {
		normalized := strings.TrimSpace(highlight)
		if normalized == "" || utf8.RuneCountInString(normalized) > 160 {
			return common.NewMessage("Service display highlight is too long")
		}
		if _, exists := seenHighlights[normalized]; exists {
			return common.NewMessage("Service display highlights cannot be repeated")
		}
		seenHighlights[normalized] = struct{}{}
	}

	allowedFields := make(map[string]struct{}, len(fields))
	for _, field := range fields {
		allowedFields[field] = struct{}{}
	}
	selectedFields := make(map[string]struct{}, len(config.Fields))
	if len(config.Fields) > len(fields) {
		return common.NewMessage("Service display field list is invalid")
	}
	for _, field := range config.Fields {
		if _, exists := allowedFields[field]; !exists {
			return common.NewMessage("Service display field is not allowed")
		}
		if _, exists := selectedFields[field]; exists {
			return common.NewMessage("Service display field cannot be repeated")
		}
		selectedFields[field] = struct{}{}
	}
	if len(config.Blocks) > 16 {
		return common.NewMessage("Service display template has too many blocks")
	}
	allowedBlocks := map[string]struct{}{
		"title": {}, "description": {}, "badge": {}, "highlights": {}, "fields": {}, "field": {},
	}
	seenBlocks := make(map[string]struct{}, len(config.Blocks))
	for _, block := range config.Blocks {
		if _, exists := allowedBlocks[block.Type]; !exists {
			return common.NewMessage("Service display template block is not allowed")
		}
		if block.Type == "field" {
			if _, exists := selectedFields[block.Field]; !exists {
				return common.NewMessage("Service display template field is not selected")
			}
		} else if block.Field != "" {
			return common.NewMessage("Service display template block binding is invalid")
		}
		blockKey := block.Type + ":" + block.Field
		if _, exists := seenBlocks[blockKey]; exists {
			return common.NewMessage("Service display template blocks cannot be repeated")
		}
		seenBlocks[blockKey] = struct{}{}
	}
	return nil
}

func ParseServiceDisplayConfig(raw, kind string) ServiceDisplayConfig {
	if raw == "" {
		return DefaultServiceDisplayConfig(kind)
	}
	var config ServiceDisplayConfig
	if err := common.UnmarshalJsonStr(raw, &config); err != nil ||
		ValidateServiceDisplayConfig(raw, kind) != nil {
		return DefaultServiceDisplayConfig(kind)
	}
	return config
}
