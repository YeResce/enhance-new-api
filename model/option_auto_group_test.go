package model

import (
	"testing"

	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestValidateOptionValueRejectsInvalidMaxTokenAutoGroups(t *testing.T) {
	for _, value := range []string{"", "0", "-1", "1.5", "invalid"} {
		t.Run(value, func(t *testing.T) {
			assert.Error(t, validateOptionValue("MaxTokenAutoGroups", value))
		})
	}
	require.NoError(t, validateOptionValue("MaxTokenAutoGroups", "999999"))
}

func TestValidateOptionValueRejectsSystemTaskRetentionBelowOneDay(t *testing.T) {
	for _, value := range []string{"", "0", "-1", "1.5", "invalid"} {
		t.Run(value, func(t *testing.T) {
			assert.Error(t, validateOptionValue("system_task_setting.retention_days", value))
		})
	}
	require.NoError(t, validateOptionValue("system_task_setting.retention_days", "1"))
	require.NoError(t, validateOptionValue("system_task_setting.retention_days", "30"))
}

func TestValidateOptionValueForIdentityVerification(t *testing.T) {
	original := *operation_setting.GetIdentityVerificationSetting()
	t.Cleanup(func() { *operation_setting.GetIdentityVerificationSetting() = original })
	setting := operation_setting.GetIdentityVerificationSetting()
	*setting = operation_setting.IdentityVerificationSetting{
		PersonalEnabled:         true,
		RestrictedActions:       []string{},
		ContentType:             operation_setting.IdentityVerificationContentTypeJSON,
		BodyTemplate:            `{"name":"{{name}}","id_number":"{{id_number}}"}`,
		EnterpriseContentType:   operation_setting.IdentityVerificationContentTypeJSON,
		EnterpriseBodyTemplate:  `{"enterprise_name":"{{enterprise_name}}","credit_code":"{{credit_code}}"}`,
		SignMode:                operation_setting.IdentityVerificationSignModeNone,
		SuccessValues:           "true,1",
		EnterpriseSuccessValues: "true,1",
		TimeoutSeconds:          10,
		MaxAttemptsPerHour:      5,
		LockAfterFailures:       5,
		LockMinutes:             30,
	}

	// Enabling requires a usable endpoint and response mapping.
	assert.Error(t, validateOptionValue("identity_verification_setting.enabled", "true"))

	assert.Error(t, validateOptionValue("identity_verification_setting.endpoint", "http://verify.example.com/api"))
	assert.Error(t, validateOptionValue("identity_verification_setting.endpoint", "https://user:pass@verify.example.com/api"))
	assert.Error(t, validateOptionValue("identity_verification_setting.endpoint", "ftp://verify.example.com/api"))
	assert.NoError(t, validateOptionValue("identity_verification_setting.endpoint", "https://verify.example.com/api"))
	assert.NoError(t, validateOptionValue("identity_verification_setting.endpoint", "http://127.0.0.1:8080/verify"))

	assert.Error(t, validateOptionValue("identity_verification_setting.restricted_actions", `["not_an_action"]`))
	assert.Error(t, validateOptionValue("identity_verification_setting.restricted_actions", `"api_call"`))
	assert.NoError(t, validateOptionValue("identity_verification_setting.restricted_actions", `["api_call","checkin","api_call"]`))

	assert.Error(t, validateOptionValue("identity_verification_setting.success_path", "bad path!"))
	assert.Error(t, validateOptionValue("identity_verification_setting.headers", `[]`))
	assert.Error(t, validateOptionValue("identity_verification_setting.headers", `{"Host":"evil.example.com"}`))
	assert.Error(t, validateOptionValue("identity_verification_setting.headers", `{"X-Tenant":"line\nbreak"}`))
	assert.NoError(t, validateOptionValue("identity_verification_setting.headers", `{"X-Tenant":"tenant"}`))

	assert.Error(t, validateOptionValue("identity_verification_setting.body_template", `{"name":"{{name}}"}`))
	assert.NoError(t, validateOptionValue("identity_verification_setting.body_template", `{"name":"{{name}}","id_number":"{{id_number}}"}`))

	assert.Error(t, validateOptionValue("identity_verification_setting.timeout_seconds", "0"))
	assert.Error(t, validateOptionValue("identity_verification_setting.timeout_seconds", "31"))
	assert.NoError(t, validateOptionValue("identity_verification_setting.timeout_seconds", "10"))
	assert.Error(t, validateOptionValue("identity_verification_setting.max_attempts_per_hour", "101"))
	assert.Error(t, validateOptionValue("identity_verification_setting.lock_minutes", "1441"))

	assert.Error(t, validateOptionValue("identity_verification_setting.api_key_configured", "true"))
	assert.Error(t, validateOptionValue("identity_verification_setting.sign_secret_configured", "true"))

	// A complete configuration can be enabled.
	setting.Endpoint = "https://verify.example.com/api"
	setting.SuccessPath = "code"
	require.NoError(t, validateOptionValue("identity_verification_setting.enabled", "true"))
}
