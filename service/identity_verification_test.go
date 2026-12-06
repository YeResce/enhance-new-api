package service

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	validIdentityNumber   = "11010519491231002X"
	validIdentityNumber2  = "440524198001010013"
	validIdentityName     = "张三"
	validIdentityNameLong = "阿卜杜拉·买买提"
	validCreditCode       = "91350100M000100Y43"
	validEnterpriseName   = "示例科技有限公司"
)

func personalProviderConfig() identityProviderConfig {
	return providerConfigFor(
		operation_setting.GetIdentityVerificationSetting(),
		operation_setting.IdentityVerificationTypePersonal,
	)
}

func personalProviderValues() map[string]string {
	return map[string]string{"name": validIdentityName, "id_number": validIdentityNumber}
}

func useIdentityProviderSetting(t *testing.T, endpoint string, mutate func(*operation_setting.IdentityVerificationSetting)) {
	t.Helper()
	original := *operation_setting.GetIdentityVerificationSetting()
	t.Cleanup(func() {
		*operation_setting.GetIdentityVerificationSetting() = original
	})
	setting := operation_setting.GetIdentityVerificationSetting()
	setting.Enabled = true
	setting.PersonalEnabled = true
	setting.EnterpriseEnabled = false
	setting.Endpoint = endpoint
	setting.ContentType = operation_setting.IdentityVerificationContentTypeJSON
	setting.BodyTemplate = `{"name":"{{name}}","id_number":"{{id_number}}","request_id":"{{request_id}}"}`
	setting.Headers = "{}"
	setting.APIKey = ""
	setting.APIKeyHeader = ""
	setting.APIKeyPrefix = ""
	setting.SignMode = operation_setting.IdentityVerificationSignModeNone
	setting.SignSecret = ""
	setting.SuccessPath = "code"
	setting.SuccessValues = "0000"
	setting.MessagePath = ""
	setting.TimeoutSeconds = 5
	if mutate != nil {
		mutate(setting)
	}
}

func TestValidateUnifiedSocialCreditCode(t *testing.T) {
	tests := []struct {
		name  string
		code  string
		valid bool
	}{
		{name: "valid", code: validCreditCode, valid: true},
		{name: "wrong check digit", code: "91350100M000100Y44"},
		{name: "too short", code: "91350100M000100Y4"},
		{name: "invalid character", code: "91350100M000100Y4I"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := ValidateUnifiedSocialCreditCode(test.code)
			if test.valid {
				assert.NoError(t, err)
				return
			}
			assert.ErrorIs(t, err, ErrIdentityInputInvalid)
		})
	}
	normalized, err := NormalizeCreditCode(" " + validCreditCode + " ")
	require.NoError(t, err)
	assert.Equal(t, validCreditCode, normalized)
}

func TestValidateChineseIDNumber(t *testing.T) {
	tests := []struct {
		name     string
		idNumber string
		valid    bool
	}{
		{name: "valid X check digit", idNumber: validIdentityNumber, valid: true},
		{name: "valid numeric check digit", idNumber: validIdentityNumber2, valid: true},
		{name: "wrong check digit", idNumber: "110105194912310021"},
		{name: "lowercase check digit", idNumber: "11010519491231002x"},
		{name: "too short", idNumber: "11010519491231002"},
		{name: "too long", idNumber: "11010519491231002XX"},
		{name: "letter in the body", idNumber: "11010519491231002A"},
		{name: "invalid month", idNumber: "11010519491331002X"},
		{name: "invalid day", idNumber: "11010519491232002X"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := ValidateChineseIDNumber(test.idNumber)
			if test.valid {
				assert.NoError(t, err)
				return
			}
			assert.ErrorIs(t, err, ErrIdentityInputInvalid)
		})
	}
}

func TestNormalizeIdentityNumberAcceptsLowercaseCheckDigit(t *testing.T) {
	normalized, err := NormalizeIdentityNumber(" 11010519491231002x ")
	require.NoError(t, err)
	assert.Equal(t, validIdentityNumber, normalized)
}

func TestNormalizeIdentityName(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  string
		valid bool
	}{
		{name: "plain name", input: " 张三 ", want: "张三", valid: true},
		{name: "collapses spaces", input: "张  三", want: "张 三", valid: true},
		{name: "full width space", input: "张\u3000三", want: "张 三", valid: true},
		{name: "latin name", input: "John Smith", want: "John Smith", valid: true},
		{name: "middle dot", input: validIdentityNameLong, want: validIdentityNameLong, valid: true},
		{name: "single rune", input: "张"},
		{name: "digits", input: "张3"},
		{name: "empty", input: "   "},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := NormalizeIdentityName(test.input)
			if test.valid {
				require.NoError(t, err)
				assert.Equal(t, test.want, got)
				return
			}
			assert.ErrorIs(t, err, ErrIdentityInputInvalid)
		})
	}
}

func TestMaskIdentityValues(t *testing.T) {
	assert.Equal(t, "张*", MaskIdentityName(validIdentityName))
	assert.Equal(t, "阿*******", MaskIdentityName(validIdentityNameLong))
	assert.Equal(t, "110***********002X", MaskIdentityNumber(validIdentityNumber))
	assert.Equal(t, "*****", MaskIdentityNumber("12345"))
}

func TestIdentityNumberHashUsesSessionSecret(t *testing.T) {
	original := common.SessionSecret
	t.Cleanup(func() { common.SessionSecret = original })
	common.SessionSecret = "first-secret"
	first := IdentityNumberHash(validIdentityNumber)
	common.SessionSecret = "first-secret"
	assert.Equal(t, first, IdentityNumberHash(validIdentityNumber))
	common.SessionSecret = "second-secret"
	assert.NotEqual(t, first, IdentityNumberHash(validIdentityNumber))
	assert.NotContains(t, first, validIdentityNumber)
}

func TestRenderIdentityBodyTemplate(t *testing.T) {
	jsonBody, err := renderIdentityBodyTemplate(
		`{"name":"{{name}}","id_number":"{{id_number}}","request_id":"{{request_id}}","timestamp":"{{timestamp}}"}`,
		operation_setting.IdentityVerificationContentTypeJSON,
		map[string]string{"name": `张"三`, "id_number": validIdentityNumber},
		"request-id", 1700000000,
	)
	require.NoError(t, err)
	assert.Contains(t, jsonBody, `张\"三`)
	assert.Contains(t, jsonBody, validIdentityNumber)
	assert.Contains(t, jsonBody, `"request-id"`)
	assert.Contains(t, jsonBody, `"1700000000"`)

	formBody, err := renderIdentityBodyTemplate(
		"name={{name}}&id_number={{id_number}}",
		operation_setting.IdentityVerificationContentTypeForm,
		map[string]string{"name": "张 三", "id_number": validIdentityNumber},
		"request-id", 1700000000,
	)
	require.NoError(t, err)
	assert.NotContains(t, formBody, "张 三")
	assert.True(t, strings.HasPrefix(formBody, "name=%E5%BC%A0+%E4%B8%89"))
	assert.Contains(t, formBody, validIdentityNumber)

	enterpriseBody, err := renderIdentityBodyTemplate(
		`{"enterprise_name":"{{enterprise_name}}","credit_code":"{{credit_code}}"}`,
		operation_setting.IdentityVerificationContentTypeJSON,
		map[string]string{"enterprise_name": validEnterpriseName, "credit_code": validCreditCode},
		"request-id", 1700000000,
	)
	require.NoError(t, err)
	assert.Contains(t, enterpriseBody, validEnterpriseName)
	assert.Contains(t, enterpriseBody, validCreditCode)
}

func TestLookupIdentityJSONPath(t *testing.T) {
	var decoded any
	require.NoError(t, common.Unmarshal([]byte(`{"data":{"result":true,"code":0},"list":[1,2]}`), &decoded))

	value, ok := lookupIdentityJSONPath(decoded, "data.result")
	require.True(t, ok)
	assert.Equal(t, "true", identityValueString(value))

	value, ok = lookupIdentityJSONPath(decoded, "data.code")
	require.True(t, ok)
	assert.Equal(t, "0", identityValueString(value))

	_, ok = lookupIdentityJSONPath(decoded, "data.missing")
	assert.False(t, ok)
	_, ok = lookupIdentityJSONPath(decoded, "data.result.deep")
	assert.False(t, ok)
	_, ok = lookupIdentityJSONPath(decoded, "")
	assert.False(t, ok)
}

func TestIdentityVerificationRequiredHonorsPolicyAndRole(t *testing.T) {
	original := *operation_setting.GetIdentityVerificationSetting()
	t.Cleanup(func() { *operation_setting.GetIdentityVerificationSetting() = original })
	setting := operation_setting.GetIdentityVerificationSetting()
	setting.Enabled = true
	setting.RestrictedActions = []string{operation_setting.IdentityActionAPICall}

	unverified := &model.UserBase{Role: common.RoleCommonUser}
	assert.True(t, IdentityVerificationRequired(unverified, operation_setting.IdentityActionAPICall))
	assert.False(t, IdentityVerificationRequired(unverified, operation_setting.IdentityActionCheckin))

	verified := &model.UserBase{Role: common.RoleCommonUser, IdentityVerified: true}
	assert.False(t, IdentityVerificationRequired(verified, operation_setting.IdentityActionAPICall))

	admin := &model.UserBase{Role: common.RoleAdminUser}
	assert.False(t, IdentityVerificationRequired(admin, operation_setting.IdentityActionAPICall))

	setting.Enabled = false
	assert.False(t, IdentityVerificationRequired(unverified, operation_setting.IdentityActionAPICall))
}

func TestCallIdentityProviderSuccess(t *testing.T) {
	var receivedBody string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		payload, err := io.ReadAll(request.Body)
		require.NoError(t, err)
		receivedBody = string(payload)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"code":"0000","data":{"result":true}}`))
	}))
	defer server.Close()
	useIdentityProviderSetting(t, server.URL, nil)

	outcome, err := callIdentityProvider(t.Context(), personalProviderConfig(), personalProviderValues())
	require.NoError(t, err)
	assert.True(t, outcome.Matched)
	assert.Equal(t, http.StatusOK, outcome.HTTPStatus)
	assert.Contains(t, receivedBody, validIdentityName)
	assert.Contains(t, receivedBody, validIdentityNumber)
	assert.NotContains(t, receivedBody, "{{")
}

func TestCallIdentityProviderSendsConfiguredAPIKeyAndSignature(t *testing.T) {
	var apiKeyHeader, signatureHeader, timestampHeader, receivedBody string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		apiKeyHeader = request.Header.Get("X-API-Key")
		signatureHeader = request.Header.Get("X-Signature")
		timestampHeader = request.Header.Get("X-Timestamp")
		payload, _ := io.ReadAll(request.Body)
		receivedBody = string(payload)
		_, _ = writer.Write([]byte(`{"code":"0000"}`))
	}))
	defer server.Close()
	useIdentityProviderSetting(t, server.URL, func(setting *operation_setting.IdentityVerificationSetting) {
		setting.APIKey = "provider-key"
		setting.APIKeyHeader = "X-API-Key"
		setting.SignMode = operation_setting.IdentityVerificationSignModeHMAC
		setting.SignSecret = "signing-secret"
	})

	outcome, err := callIdentityProvider(t.Context(), personalProviderConfig(), personalProviderValues())
	require.NoError(t, err)
	assert.True(t, outcome.Matched)
	assert.Equal(t, "provider-key", apiKeyHeader)

	var payload struct {
		RequestId string `json:"request_id"`
	}
	require.NoError(t, common.UnmarshalJsonStr(receivedBody, &payload))
	require.NotEmpty(t, payload.RequestId)
	timestamp, err := strconv.ParseInt(timestampHeader, 10, 64)
	require.NoError(t, err)
	assert.Equal(t, identitySignature("signing-secret", timestamp, payload.RequestId, receivedBody), signatureHeader)
}

func TestCallIdentityProviderFailures(t *testing.T) {
	tests := []struct {
		name    string
		handler http.HandlerFunc
		want    error
	}{
		{
			name: "provider rejected",
			handler: func(writer http.ResponseWriter, _ *http.Request) {
				_, _ = writer.Write([]byte(`{"code":"1001","message":"name or id mismatch"}`))
			},
			want: ErrIdentityProviderRejected,
		},
		{
			name: "non 2xx status",
			handler: func(writer http.ResponseWriter, _ *http.Request) {
				writer.WriteHeader(http.StatusBadGateway)
				_, _ = writer.Write([]byte(`{"code":"0000"}`))
			},
			want: ErrIdentityProviderUnavailable,
		},
		{
			name: "malformed json",
			handler: func(writer http.ResponseWriter, _ *http.Request) {
				_, _ = writer.Write([]byte(`not-json`))
			},
			want: ErrIdentityProviderUnavailable,
		},
		{
			name: "missing success path",
			handler: func(writer http.ResponseWriter, _ *http.Request) {
				_, _ = writer.Write([]byte(`{"data":{}}`))
			},
			want: ErrIdentityProviderUnavailable,
		},
		{
			name: "oversized response",
			handler: func(writer http.ResponseWriter, _ *http.Request) {
				_, _ = writer.Write([]byte(strings.Repeat("a", identityVerificationBodyLimit+1)))
			},
			want: ErrIdentityProviderUnavailable,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(test.handler)
			defer server.Close()
			useIdentityProviderSetting(t, server.URL, nil)
			_, err := callIdentityProvider(t.Context(), personalProviderConfig(), personalProviderValues())
			assert.ErrorIs(t, err, test.want)
		})
	}
}

func TestCallIdentityProviderDoesNotFollowRedirects(t *testing.T) {
	var followed atomic.Bool
	redirectTarget := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		followed.Store(true)
		_, _ = writer.Write([]byte(`{"code":"0000"}`))
	}))
	defer redirectTarget.Close()
	redirector := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		http.Redirect(writer, request, redirectTarget.URL, http.StatusFound)
	}))
	defer redirector.Close()
	useIdentityProviderSetting(t, redirector.URL, nil)

	_, err := callIdentityProvider(t.Context(), personalProviderConfig(), personalProviderValues())
	assert.ErrorIs(t, err, ErrIdentityProviderUnavailable)
	assert.False(t, followed.Load())
}

func TestCallIdentityProviderFormContentType(t *testing.T) {
	var receivedBody, receivedContentType string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		payload, err := io.ReadAll(request.Body)
		require.NoError(t, err)
		receivedBody, receivedContentType = string(payload), request.Header.Get("Content-Type")
		_, _ = writer.Write([]byte(`{"code":"0000"}`))
	}))
	defer server.Close()
	useIdentityProviderSetting(t, server.URL, func(setting *operation_setting.IdentityVerificationSetting) {
		setting.ContentType = operation_setting.IdentityVerificationContentTypeForm
		setting.BodyTemplate = "name={{name}}&id_number={{id_number}}"
	})

	outcome, err := callIdentityProvider(t.Context(), personalProviderConfig(), personalProviderValues())
	require.NoError(t, err)
	assert.True(t, outcome.Matched)
	assert.Equal(t, operation_setting.IdentityVerificationContentTypeForm, receivedContentType)
	assert.True(t, strings.HasPrefix(receivedBody, "name=%E5%BC%A0"))
}

func TestCallEnterpriseProviderUsesEnterpriseMapping(t *testing.T) {
	var receivedBody, receivedContentType string
	testCases := []struct {
		name         string
		responseBody string
		wantError    error
	}{
		{
			name:         "all four elements match",
			responseBody: `{"code":"200000","message":"success","data":{"companyNameMatch":"1","creditCodeMatch":"1","legalPerNameMatch":"1","idNoMatch":"1"}}`,
		},
		{
			name:         "one of the four elements does not match",
			responseBody: `{"code":"200000","data":{"companyNameMatch":"1","creditCodeMatch":"1","legalPerNameMatch":"2","idNoMatch":"1"}}`,
			wantError:    ErrIdentityProviderRejected,
		},
		{
			name:         "provider reports a failed verification code",
			responseBody: `{"code":"400000","data":{"companyNameMatch":"1","creditCodeMatch":"1","legalPerNameMatch":"1","idNoMatch":"1"}}`,
			wantError:    ErrIdentityProviderRejected,
		},
		{
			name:         "provider omits a required match result",
			responseBody: `{"code":"200000","data":{"companyNameMatch":"1","creditCodeMatch":"1","legalPerNameMatch":"1"}}`,
			wantError:    ErrIdentityProviderUnavailable,
		},
	}
	for _, testCase := range testCases {
		t.Run(testCase.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				payload, err := io.ReadAll(request.Body)
				require.NoError(t, err)
				receivedBody, receivedContentType = string(payload), request.Header.Get("Content-Type")
				assert.Equal(t, "test-token", request.Header.Get("X-APISpace-Token"))
				_, _ = writer.Write([]byte(testCase.responseBody))
			}))
			defer server.Close()
			useIdentityProviderSetting(t, "", func(setting *operation_setting.IdentityVerificationSetting) {
				setting.PersonalEnabled = false
				setting.EnterpriseEnabled = true
				setting.EnterpriseEndpoint = server.URL
				setting.EnterpriseContentType = operation_setting.IdentityVerificationContentTypeForm
				setting.EnterpriseHeaders = "{}"
				setting.APIKey = "test-token"
				setting.APIKeyHeader = "X-APISpace-Token"
				setting.EnterpriseBodyTemplate = "entName={{enterprise_name}}&legalPerName={{legal_person_name}}&creditCode={{credit_code}}&idNum={{legal_person_id_number}}"
				setting.EnterpriseSuccessPath = "code=200000,data.companyNameMatch,data.creditCodeMatch,data.legalPerNameMatch,data.idNoMatch"
				setting.EnterpriseSuccessValues = "1"
			})

			setting := operation_setting.GetIdentityVerificationSetting()
			prepared, err := prepareIdentityInput(setting, IdentityVerificationInput{
				Type:                operation_setting.IdentityVerificationTypeEnterprise,
				EnterpriseName:      validEnterpriseName,
				CreditCode:          validCreditCode,
				LegalPersonName:     validIdentityName,
				LegalPersonIdNumber: validIdentityNumber,
			}, false)
			require.NoError(t, err)
			config := providerConfigFor(setting, operation_setting.IdentityVerificationTypeEnterprise)
			outcome, err := callIdentityProvider(t.Context(), config, prepared.Values)
			if testCase.wantError != nil {
				assert.ErrorIs(t, err, testCase.wantError)
				return
			}
			require.NoError(t, err)
			assert.True(t, outcome.Matched)
			assert.Equal(t, operation_setting.IdentityVerificationContentTypeForm, receivedContentType)
			assert.Contains(t, receivedBody, "entName="+url.QueryEscape(validEnterpriseName))
			assert.Contains(t, receivedBody, "legalPerName="+url.QueryEscape(validIdentityName))
			assert.Contains(t, receivedBody, "creditCode="+validCreditCode)
			assert.Contains(t, receivedBody, "idNum="+validIdentityNumber)
			assert.NotContains(t, receivedBody, "{{")
		})
	}
}

func TestEnterpriseSuccessPathOptionAcceptsExpectedValues(t *testing.T) {
	useIdentityProviderSetting(t, "", func(setting *operation_setting.IdentityVerificationSetting) {
		setting.Enabled = false
	})
	path := "code=200000,data.companyNameMatch,data.creditCodeMatch,data.legalPerNameMatch,data.idNoMatch"
	require.NoError(t, operation_setting.ValidateIdentityVerificationOption(
		"identity_verification_setting.enterprise_success_path",
		path,
	))
	assert.Error(t, operation_setting.ValidateIdentityVerificationOption(
		"identity_verification_setting.enterprise_success_path",
		"code=,data.companyNameMatch",
	))
}

func TestPrepareEnterpriseIdentity(t *testing.T) {
	useIdentityProviderSetting(t, "", func(setting *operation_setting.IdentityVerificationSetting) {
		setting.EnterpriseEnabled = true
	})
	prepared, err := prepareIdentityInput(
		operation_setting.GetIdentityVerificationSetting(),
		IdentityVerificationInput{
			Type:           operation_setting.IdentityVerificationTypeEnterprise,
			EnterpriseName: " 示例科技有限公司 ",
			CreditCode:     strings.ToLower(validCreditCode),
		},
		true,
	)
	require.NoError(t, err)
	assert.Equal(t, operation_setting.IdentityVerificationTypeEnterprise, prepared.Type)
	assert.Equal(t, "示例******", prepared.EnterpriseNameMasked)
	assert.Equal(t, "9135**********0Y43", prepared.CreditCodeMasked)
	assert.Equal(t, validCreditCode, prepared.Values["credit_code"])
	assert.Empty(t, prepared.IdNumberHash)
	assert.NotEmpty(t, prepared.CreditCodeHash)
}

func TestPrepareEnterpriseIdentityRequiresLegalRepresentativeWhenTemplateUsesIt(t *testing.T) {
	useIdentityProviderSetting(t, "", func(setting *operation_setting.IdentityVerificationSetting) {
		setting.EnterpriseEnabled = true
		setting.EnterpriseBodyTemplate = "entName={{enterprise_name}}&legalPerName={{legal_person_name}}&creditCode={{credit_code}}&idNum={{legal_person_id_number}}"
	})
	setting := operation_setting.GetIdentityVerificationSetting()
	input := IdentityVerificationInput{
		Type:           operation_setting.IdentityVerificationTypeEnterprise,
		EnterpriseName: validEnterpriseName,
		CreditCode:     validCreditCode,
	}
	_, err := prepareIdentityInput(setting, input, true)
	assert.ErrorIs(t, err, ErrIdentityInputInvalid)

	input.LegalPersonName = validIdentityName
	input.LegalPersonIdNumber = validIdentityNumber
	prepared, err := prepareIdentityInput(setting, input, true)
	require.NoError(t, err)
	assert.Equal(t, validIdentityName, prepared.Values["legal_person_name"])
	assert.Equal(t, validIdentityNumber, prepared.Values["legal_person_id_number"])
}

func TestTestIdentityProviderRejectsInvalidInputWithoutCallingProvider(t *testing.T) {
	var called atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		called.Store(true)
		_, _ = writer.Write([]byte(`{"code":"0000"}`))
	}))
	defer server.Close()
	useIdentityProviderSetting(t, server.URL, nil)

	_, err := TestIdentityProvider(t.Context(), IdentityVerificationInput{
		Type: operation_setting.IdentityVerificationTypePersonal, RealName: validIdentityName, IdNumber: "110105194912310021",
	})
	assert.ErrorIs(t, err, ErrIdentityInputInvalid)
	assert.False(t, called.Load())
}
