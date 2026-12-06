package operation_setting

import (
	"net"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

// Identity verification restricted actions. These values are part of the
// administrator-facing policy and must stay stable: they are persisted as a
// JSON array and validated column by column.
const (
	IdentityActionRegister    = "register"
	IdentityActionAPICall     = "api_call"
	IdentityActionTokenCreate = "token_create"
	IdentityActionTopUp       = "topup"
	IdentityActionCheckin     = "checkin"
	IdentityActionAffTransfer = "aff_transfer"
)

const (
	IdentityVerificationContentTypeJSON = "application/json"
	IdentityVerificationContentTypeForm = "application/x-www-form-urlencoded"

	IdentityVerificationSignModeNone   = "none"
	IdentityVerificationSignModeHMAC   = "hmac_sha256"
	identityVerificationMaxAttempts    = 100
	identityVerificationMaxTimeout     = 30
	identityVerificationMaxLockMinutes = 1440
)

// IdentityVerificationActions lists every restricted action an administrator can
// select. The order is the display order of the web console.
var IdentityVerificationActions = []string{
	IdentityActionRegister,
	IdentityActionAPICall,
	IdentityActionTokenCreate,
	IdentityActionTopUp,
	IdentityActionCheckin,
	IdentityActionAffTransfer,
}

const (
	IdentityVerificationTypePersonal   = "personal"
	IdentityVerificationTypeEnterprise = "enterprise"
)

// IdentityVerificationSetting is the administrator policy for two-element
// real-name verification. Personal verification checks a name and mainland
// China ID number; enterprise verification checks a company name and unified
// social credit code. It never contains per-user verification data.
type IdentityVerificationSetting struct {
	Enabled           bool     `json:"enabled"`
	PersonalEnabled   bool     `json:"personal_enabled"`
	EnterpriseEnabled bool     `json:"enterprise_enabled"`
	RestrictedActions []string `json:"restricted_actions"`

	ProviderName string `json:"provider_name"`
	Endpoint     string `json:"endpoint"`
	ContentType  string `json:"content_type"`
	Headers      string `json:"headers"`
	BodyTemplate string `json:"body_template"`
	APIKey       string `json:"api_key"`
	APIKeyHeader string `json:"api_key_header"`
	APIKeyPrefix string `json:"api_key_prefix"`

	SignMode        string `json:"sign_mode"`
	SignHeader      string `json:"sign_header"`
	TimestampHeader string `json:"timestamp_header"`
	SignSecret      string `json:"sign_secret"`

	SuccessPath   string `json:"success_path"`
	SuccessValues string `json:"success_values"`
	MessagePath   string `json:"message_path"`

	EnterpriseEndpoint      string `json:"enterprise_endpoint"`
	EnterpriseContentType   string `json:"enterprise_content_type"`
	EnterpriseHeaders       string `json:"enterprise_headers"`
	EnterpriseBodyTemplate  string `json:"enterprise_body_template"`
	EnterpriseSuccessPath   string `json:"enterprise_success_path"`
	EnterpriseSuccessValues string `json:"enterprise_success_values"`
	EnterpriseMessagePath   string `json:"enterprise_message_path"`

	TimeoutSeconds     int `json:"timeout_seconds"`
	MaxAttemptsPerHour int `json:"max_attempts_per_hour"`
	LockAfterFailures  int `json:"lock_after_failures"`
	LockMinutes        int `json:"lock_minutes"`
}

const defaultIdentityVerificationBodyTemplate = `{"name":"{{name}}","id_number":"{{id_number}}"}`

const defaultIdentityVerificationEnterpriseBodyTemplate = `{"enterprise_name":"{{enterprise_name}}","credit_code":"{{credit_code}}"}`

var identityVerificationSetting = IdentityVerificationSetting{
	PersonalEnabled:         true,
	EnterpriseEnabled:       false,
	RestrictedActions:       []string{},
	ProviderName:            "",
	Endpoint:                "",
	ContentType:             IdentityVerificationContentTypeJSON,
	Headers:                 "{}",
	BodyTemplate:            defaultIdentityVerificationBodyTemplate,
	APIKey:                  "",
	APIKeyHeader:            "",
	APIKeyPrefix:            "",
	SignMode:                IdentityVerificationSignModeNone,
	SignHeader:              "X-Signature",
	TimestampHeader:         "X-Timestamp",
	SignSecret:              "",
	SuccessPath:             "",
	SuccessValues:           "true,1",
	MessagePath:             "",
	EnterpriseEndpoint:      "",
	EnterpriseContentType:   IdentityVerificationContentTypeJSON,
	EnterpriseHeaders:       "{}",
	EnterpriseBodyTemplate:  defaultIdentityVerificationEnterpriseBodyTemplate,
	EnterpriseSuccessPath:   "",
	EnterpriseSuccessValues: "true,1",
	EnterpriseMessagePath:   "",
	TimeoutSeconds:          10,
	MaxAttemptsPerHour:      5,
	LockAfterFailures:       5,
	LockMinutes:             30,
}

func init() {
	config.GlobalConfig.Register("identity_verification_setting", &identityVerificationSetting)
}

func GetIdentityVerificationSetting() *IdentityVerificationSetting {
	return &identityVerificationSetting
}

// ActionRestricted reports whether action is blocked for unverified users. The
// master switch always wins: a disabled feature restricts nothing.
func (s *IdentityVerificationSetting) ActionRestricted(action string) bool {
	if s == nil || !s.Enabled {
		return false
	}
	return slices.Contains(s.RestrictedActions, action)
}

// RegistrationRequiresVerification reports whether standard registration must
// be completed together with a successful identity verification.
func (s *IdentityVerificationSetting) RegistrationRequiresVerification() bool {
	return s.ActionRestricted(IdentityActionRegister)
}

func (s *IdentityVerificationSetting) DefaultBodyTemplate() string {
	return defaultIdentityVerificationBodyTemplate
}

func (s *IdentityVerificationSetting) DefaultEnterpriseBodyTemplate() string {
	return defaultIdentityVerificationEnterpriseBodyTemplate
}

func (s *IdentityVerificationSetting) EnterpriseRequiresLegalRepresentative() bool {
	return strings.Contains(s.EnterpriseBodyTemplate, "{{legal_person_name}}") ||
		strings.Contains(s.EnterpriseBodyTemplate, "{{legal_person_id_number}}")
}

// VerificationTypes lists the verification types users may choose, in display
// order. The master switch still decides whether verification is offered.
func (s *IdentityVerificationSetting) VerificationTypes() []string {
	types := make([]string, 0, 2)
	if s.PersonalEnabled {
		types = append(types, IdentityVerificationTypePersonal)
	}
	if s.EnterpriseEnabled {
		types = append(types, IdentityVerificationTypeEnterprise)
	}
	return types
}

// TypeEnabled reports whether a specific verification type is available.
func (s *IdentityVerificationSetting) TypeEnabled(verificationType string) bool {
	switch verificationType {
	case IdentityVerificationTypePersonal:
		return s.PersonalEnabled
	case IdentityVerificationTypeEnterprise:
		return s.EnterpriseEnabled
	default:
		return false
	}
}

// ValidateIdentityVerificationOption validates one option update of the
// identity verification module. When the resulting configuration would be
// enabled, the whole configuration is validated so a half-configured provider
// cannot be switched on.
func ValidateIdentityVerificationOption(key, value string) error {
	field, ok := strings.CutPrefix(key, "identity_verification_setting.")
	if !ok {
		return nil
	}
	if field == "api_key_configured" || field == "sign_secret_configured" {
		return common.NewMessage("This value is managed automatically")
	}
	candidate := identityVerificationSetting
	if err := applyIdentityVerificationField(&candidate, field, value); err != nil {
		return err
	}
	if candidate.Enabled {
		return validateIdentityVerificationComplete(candidate)
	}
	return nil
}

func applyIdentityVerificationField(setting *IdentityVerificationSetting, field, value string) error {
	switch field {
	case "enabled":
		enabled, err := strconv.ParseBool(value)
		if err != nil {
			return common.NewMessage("Invalid parameters")
		}
		setting.Enabled = enabled
	case "personal_enabled":
		enabled, err := strconv.ParseBool(value)
		if err != nil {
			return common.NewMessage("Invalid parameters")
		}
		setting.PersonalEnabled = enabled
	case "enterprise_enabled":
		enabled, err := strconv.ParseBool(value)
		if err != nil {
			return common.NewMessage("Invalid parameters")
		}
		setting.EnterpriseEnabled = enabled
	case "restricted_actions":
		actions, err := parseIdentityVerificationActions(value)
		if err != nil {
			return err
		}
		setting.RestrictedActions = actions
	case "provider_name":
		if len(value) > 64 {
			return common.NewMessage("Invalid parameters")
		}
		setting.ProviderName = strings.TrimSpace(value)
	case "endpoint":
		if len(value) > 2048 {
			return common.NewMessage("Invalid parameters")
		}
		trimmed := strings.TrimSpace(value)
		if _, err := parseIdentityEndpoint(trimmed); err != nil {
			return err
		}
		setting.Endpoint = trimmed
	case "content_type":
		if value != IdentityVerificationContentTypeJSON && value != IdentityVerificationContentTypeForm {
			return common.NewMessage("Invalid parameters")
		}
		setting.ContentType = value
	case "headers":
		if err := validateIdentityHeaders(value); err != nil {
			return err
		}
		setting.Headers = value
	case "body_template":
		if len(value) > 8192 {
			return common.NewMessage("Invalid parameters")
		}
		if value != "" && (!strings.Contains(value, "{{name}}") || !strings.Contains(value, "{{id_number}}")) {
			return common.NewMessage("The request body template must contain the name and id_number placeholders")
		}
		setting.BodyTemplate = value
	case "api_key":
		if err := validateIdentitySecret(value); err != nil {
			return err
		}
		setting.APIKey = value
	case "api_key_header":
		if value != "" && !validIdentityHeaderName(value) {
			return common.NewMessage("Invalid parameters")
		}
		if isManagedIdentityHeader(value) {
			return common.NewMessage("The {{name}} header is managed automatically", map[string]any{"name": value})
		}
		setting.APIKeyHeader = value
	case "api_key_prefix":
		if len(value) > 64 || strings.ContainsAny(value, "\r\n") {
			return common.NewMessage("Invalid parameters")
		}
		setting.APIKeyPrefix = value
	case "sign_mode":
		if value != IdentityVerificationSignModeNone && value != IdentityVerificationSignModeHMAC {
			return common.NewMessage("Invalid parameters")
		}
		setting.SignMode = value
	case "sign_header":
		if value != "" && !validIdentityHeaderName(value) {
			return common.NewMessage("Invalid parameters")
		}
		if isManagedIdentityHeader(value) {
			return common.NewMessage("The {{name}} header is managed automatically", map[string]any{"name": value})
		}
		setting.SignHeader = value
	case "timestamp_header":
		if value != "" && !validIdentityHeaderName(value) {
			return common.NewMessage("Invalid parameters")
		}
		if isManagedIdentityHeader(value) {
			return common.NewMessage("The {{name}} header is managed automatically", map[string]any{"name": value})
		}
		setting.TimestampHeader = value
	case "sign_secret":
		if err := validateIdentitySecret(value); err != nil {
			return err
		}
		setting.SignSecret = value
	case "success_path":
		if !validIdentityJSONPath(value) {
			return common.NewMessage("Invalid response path")
		}
		setting.SuccessPath = value
	case "success_values":
		if _, err := parseIdentitySuccessValues(value); err != nil {
			return err
		}
		setting.SuccessValues = value
	case "message_path":
		if !validIdentityJSONPath(value) {
			return common.NewMessage("Invalid response path")
		}
		setting.MessagePath = value
	case "enterprise_endpoint":
		if len(value) > 2048 {
			return common.NewMessage("Invalid parameters")
		}
		trimmed := strings.TrimSpace(value)
		if _, err := parseIdentityEndpoint(trimmed); err != nil {
			return err
		}
		setting.EnterpriseEndpoint = trimmed
	case "enterprise_content_type":
		if value != IdentityVerificationContentTypeJSON && value != IdentityVerificationContentTypeForm {
			return common.NewMessage("Invalid parameters")
		}
		setting.EnterpriseContentType = value
	case "enterprise_headers":
		if err := validateIdentityHeaders(value); err != nil {
			return err
		}
		setting.EnterpriseHeaders = value
	case "enterprise_body_template":
		if len(value) > 8192 {
			return common.NewMessage("Invalid parameters")
		}
		if value != "" && (!strings.Contains(value, "{{enterprise_name}}") || !strings.Contains(value, "{{credit_code}}")) {
			return common.NewMessage("The enterprise request body template must contain the enterprise_name and credit_code placeholders")
		}
		setting.EnterpriseBodyTemplate = value
	case "enterprise_success_path":
		if len(value) > 128 {
			return common.NewMessage("Invalid response path")
		}
		if strings.TrimSpace(value) != "" {
			for check := range strings.SplitSeq(value, ",") {
				path, expected, hasExpected := strings.Cut(check, "=")
				if strings.TrimSpace(path) == "" || !validIdentityJSONPath(path) ||
					(hasExpected && strings.TrimSpace(expected) == "") {
					return common.NewMessage("Invalid response path")
				}
			}
		}
		setting.EnterpriseSuccessPath = value
	case "enterprise_success_values":
		if _, err := parseIdentitySuccessValues(value); err != nil {
			return err
		}
		setting.EnterpriseSuccessValues = value
	case "enterprise_message_path":
		if !validIdentityJSONPath(value) {
			return common.NewMessage("Invalid response path")
		}
		setting.EnterpriseMessagePath = value
	case "timeout_seconds":
		number, err := parseIdentityInt(value, 1, identityVerificationMaxTimeout)
		if err != nil {
			return err
		}
		setting.TimeoutSeconds = number
	case "max_attempts_per_hour":
		number, err := parseIdentityInt(value, 1, identityVerificationMaxAttempts)
		if err != nil {
			return err
		}
		setting.MaxAttemptsPerHour = number
	case "lock_after_failures":
		number, err := parseIdentityInt(value, 1, 20)
		if err != nil {
			return err
		}
		setting.LockAfterFailures = number
	case "lock_minutes":
		number, err := parseIdentityInt(value, 0, identityVerificationMaxLockMinutes)
		if err != nil {
			return err
		}
		setting.LockMinutes = number
	default:
		return common.NewMessage("Invalid parameters")
	}
	return nil
}

func validateIdentityVerificationComplete(setting IdentityVerificationSetting) error {
	if !setting.PersonalEnabled && !setting.EnterpriseEnabled {
		return common.NewMessage("Enable personal verification, enterprise verification, or both")
	}
	if !setting.PersonalEnabled && slices.Contains(setting.RestrictedActions, IdentityActionRegister) {
		return common.NewMessage("Registration requires personal verification")
	}
	if setting.PersonalEnabled {
		if err := validateIdentityVerificationType(
			setting.Endpoint, setting.SuccessPath, setting.SuccessValues,
			setting.Headers, setting.ContentType,
			"Enter the identity verification endpoint before enabling the feature",
			"Enter the response success path before enabling the feature",
		); err != nil {
			return err
		}
	} else {
		if _, err := parseIdentityEndpoint(setting.Endpoint); err != nil {
			return err
		}
		if _, err := parseIdentitySuccessValues(setting.SuccessValues); err != nil {
			return err
		}
		if err := validateIdentityHeaders(setting.Headers); err != nil {
			return err
		}
	}
	if setting.EnterpriseEnabled {
		if err := validateIdentityVerificationType(
			setting.EnterpriseEndpoint, setting.EnterpriseSuccessPath, setting.EnterpriseSuccessValues,
			setting.EnterpriseHeaders, setting.EnterpriseContentType,
			"Enter the enterprise verification endpoint before enabling the feature",
			"Enter the enterprise response success path before enabling the feature",
		); err != nil {
			return err
		}
	} else {
		if _, err := parseIdentityEndpoint(setting.EnterpriseEndpoint); err != nil {
			return err
		}
		if _, err := parseIdentitySuccessValues(setting.EnterpriseSuccessValues); err != nil {
			return err
		}
		if err := validateIdentityHeaders(setting.EnterpriseHeaders); err != nil {
			return err
		}
	}
	if setting.SignMode == IdentityVerificationSignModeHMAC && strings.TrimSpace(setting.SignSecret) == "" {
		return common.NewMessage("Enter the signature secret before enabling HMAC signing")
	}
	return nil
}

func validateIdentityVerificationType(endpoint, successPath, successValues, headers, contentType, missingEndpointMessage, missingPathMessage string) error {
	parsed, err := parseIdentityEndpoint(endpoint)
	if err != nil {
		return err
	}
	if parsed == nil {
		return common.NewMessage(missingEndpointMessage)
	}
	if strings.TrimSpace(successPath) == "" {
		return common.NewMessage(missingPathMessage)
	}
	if _, err := parseIdentitySuccessValues(successValues); err != nil {
		return err
	}
	if err := validateIdentityHeaders(headers); err != nil {
		return err
	}
	if contentType != IdentityVerificationContentTypeJSON && contentType != IdentityVerificationContentTypeForm {
		return common.NewMessage("Invalid parameters")
	}
	return nil
}

// parseIdentityEndpoint validates the configured endpoint and returns the parsed
// URL. Plain HTTP is accepted only for loopback hosts so a sidecar proxy can be
// used without weakening transport security for remote providers.
func parseIdentityEndpoint(value string) (*url.URL, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" || parsed.User != nil {
		return nil, common.NewMessage("Invalid identity verification endpoint")
	}
	if parsed.Scheme == "https" {
		return parsed, nil
	}
	if parsed.Scheme != "http" {
		return nil, common.NewMessage("The identity verification endpoint must use HTTPS")
	}
	host := parsed.Hostname()
	if host == "localhost" {
		return parsed, nil
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		return parsed, nil
	}
	return nil, common.NewMessage("The identity verification endpoint must use HTTPS")
}

func validateIdentitySecret(value string) error {
	if len(value) > 4096 || strings.ContainsAny(value, "\r\n") {
		return common.NewMessage("Invalid parameters")
	}
	return nil
}

func validateIdentityHeaders(value string) error {
	if len(value) > 8192 {
		return common.NewMessage("Invalid parameters")
	}
	if strings.TrimSpace(value) == "" {
		return nil
	}
	headers := map[string]string{}
	if err := common.UnmarshalJsonStr(value, &headers); err != nil {
		return common.NewMessage("Request headers must be a JSON object of string values")
	}
	if len(headers) > 32 {
		return common.NewMessage("Too many request headers")
	}
	for name, headerValue := range headers {
		if !validIdentityHeaderName(name) {
			return common.NewMessage("Invalid request header name: {{name}}", map[string]any{"name": name})
		}
		if isManagedIdentityHeader(name) {
			return common.NewMessage("The {{name}} header is managed automatically", map[string]any{"name": name})
		}
		if len(headerValue) > 1024 || strings.ContainsAny(headerValue, "\r\n") {
			return common.NewMessage("Invalid request header value: {{name}}", map[string]any{"name": name})
		}
	}
	return nil
}

func isManagedIdentityHeader(name string) bool {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "host", "content-length", "transfer-encoding", "connection", "content-type":
		return true
	}
	return false
}

func validIdentityHeaderName(name string) bool {
	if name == "" || len(name) > 128 {
		return false
	}
	for _, char := range name {
		if !isIdentityTokenChar(char) {
			return false
		}
	}
	return true
}

func isIdentityTokenChar(char rune) bool {
	switch {
	case char >= 'a' && char <= 'z', char >= 'A' && char <= 'Z', char >= '0' && char <= '9':
		return true
	}
	return strings.ContainsRune("!#$%&'*+-.^_`|~", char)
}

func validIdentityJSONPath(path string) bool {
	path = strings.TrimSpace(path)
	if path == "" {
		return true
	}
	if len(path) > 128 {
		return false
	}
	for segment := range strings.SplitSeq(path, ".") {
		if segment == "" || len(segment) > 64 {
			return false
		}
		for _, char := range segment {
			if !(char >= 'a' && char <= 'z') && !(char >= 'A' && char <= 'Z') && !(char >= '0' && char <= '9') && char != '_' && char != '-' {
				return false
			}
		}
	}
	return true
}

func parseIdentityVerificationActions(value string) ([]string, error) {
	var raw []string
	if err := common.UnmarshalJsonStr(value, &raw); err != nil {
		return nil, common.NewMessage("Restricted actions must be a JSON array of known actions")
	}
	actions := make([]string, 0, len(raw))
	for _, action := range raw {
		action = strings.TrimSpace(action)
		if !slices.Contains(IdentityVerificationActions, action) {
			return nil, common.NewMessage("Unknown identity verification action: {{action}}", map[string]any{"action": action})
		}
		if !slices.Contains(actions, action) {
			actions = append(actions, action)
		}
	}
	if len(actions) > len(IdentityVerificationActions) {
		return nil, common.NewMessage("Too many restricted actions")
	}
	return actions, nil
}

func parseIdentitySuccessValues(value string) ([]string, error) {
	if len(value) > 256 {
		return nil, common.NewMessage("Invalid response success values")
	}
	values := make([]string, 0, 4)
	for _, part := range strings.Split(value, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		values = append(values, part)
	}
	if len(values) == 0 {
		return nil, common.NewMessage("Enter at least one response success value")
	}
	return values, nil
}

func parseIdentityInt(value string, minimum, maximum int) (int, error) {
	number, err := strconv.Atoi(strings.TrimSpace(value))
	if err != nil || number < minimum || number > maximum {
		return 0, common.NewMessage("Invalid parameters")
	}
	return number, nil
}
