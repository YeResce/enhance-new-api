package service

import (
	"context"
	"crypto/hmac"
	"errors"
	"fmt"
	"io"
	"iter"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"gorm.io/gorm"
)

const (
	identityVerificationHashPurpose = "identity-verification:v1:"
	identityVerificationTimeout     = 30 * time.Second
	identityVerificationBodyLimit   = 64 * 1024
	identityVerificationWindow      = int64(3600)
	identityVerificationUserAgent   = "new-api-identity/1"

	identityCreditCodeCharset = "0123456789ABCDEFGHJKLMNPQRTUWXY"
)

var identityCreditCodeWeights = []int{1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28}

var (
	ErrIdentityVerificationDisabled    = errors.New("identity verification is not enabled")
	ErrIdentityInputInvalid            = errors.New("identity information is invalid")
	ErrIdentityProviderRejected        = errors.New("identity verification was rejected")
	ErrIdentityProviderUnavailable     = errors.New("identity verification service is unavailable")
	ErrIdentityDuplicate               = errors.New("identity is already linked to another account")
	ErrIdentityAlreadyVerified         = errors.New("identity is already verified")
	ErrIdentityVerificationLocked      = errors.New("identity verification is temporarily locked")
	ErrIdentityVerificationRateLimited = errors.New("too many identity verification attempts")
	ErrIdentityTypeUnavailable         = errors.New("identity verification type is not enabled")
	errIdentityBindingKeyMissing       = errors.New("identity verification key is missing")
)

// IdentityVerificationInput is the typed payload of a verification attempt.
// Personal verification uses RealName and IdNumber; enterprise verification
// uses EnterpriseName and CreditCode, with optional legal representative details.
type IdentityVerificationInput struct {
	Type                string `json:"verification_type"`
	RealName            string `json:"real_name"`
	IdNumber            string `json:"id_number"`
	EnterpriseName      string `json:"enterprise_name"`
	CreditCode          string `json:"credit_code"`
	LegalPersonName     string `json:"legal_person_name"`
	LegalPersonIdNumber string `json:"legal_person_id_number"`
}

// IdentityVerificationResult is the safe, non-secret result of a successful
// verification. Plaintext identity data never leaves the request.
type IdentityVerificationResult struct {
	Type                     string
	NameMasked               string
	NameFingerprint          string `json:"-"`
	IdNumberMasked           string
	IdNumberHash             string `json:"-"`
	EnterpriseNameMasked     string
	CreditCodeMasked         string
	CreditCodeHash           string `json:"-"`
	Provider                 string
	RequestId                string
	ReauthenticationRequired bool
}

// IdentityProviderOutcome is what the configured provider returned. It is only
// exposed to administrators through the connection test.
type IdentityProviderOutcome struct {
	Matched         bool
	HTTPStatus      int
	ProviderMessage string
	RequestId       string
}

// IdentityRetryError carries the remaining lock or rate-limit window.
type IdentityRetryError struct {
	Err        error
	RetryAfter int64
}

func (e *IdentityRetryError) Error() string {
	return e.Err.Error()
}

func (e *IdentityRetryError) Unwrap() error {
	return e.Err
}

// IdentityVerificationRequired reports whether an authenticated user must still
// complete identity verification before using action. Administrators and the
// root user are always exempt so an administrator cannot lock themselves out.
func IdentityVerificationRequired(user *model.UserBase, action string) bool {
	if user == nil {
		return false
	}
	if user.Role >= common.RoleAdminUser {
		return false
	}
	if user.IdentityVerified {
		return false
	}
	return operation_setting.GetIdentityVerificationSetting().ActionRestricted(action)
}

// IdentityVerificationRequiredForRegistration reports whether new accounts must
// be created together with a successful personal identity verification.
func IdentityVerificationRequiredForRegistration() bool {
	setting := operation_setting.GetIdentityVerificationSetting()
	return setting.Enabled && setting.PersonalEnabled && setting.RegistrationRequiresVerification()
}

// IdentityVerificationRestrictedActions returns a copy of the configured action
// list for status responses.
func IdentityVerificationRestrictedActions() []string {
	actions := operation_setting.GetIdentityVerificationSetting().RestrictedActions
	result := make([]string, len(actions))
	copy(result, actions)
	return result
}

// IdentityVerificationProviderName returns the administrator-facing provider
// label, if configured.
func IdentityVerificationProviderName() string {
	return strings.TrimSpace(operation_setting.GetIdentityVerificationSetting().ProviderName)
}

// IdentityVerificationTypes returns the types users may choose.
func IdentityVerificationTypes() []string {
	return operation_setting.GetIdentityVerificationSetting().VerificationTypes()
}

// CheckPersonalIdentityRequirement reports configuration problems to administrators.
func CheckPersonalIdentityRequirement() error {
	setting := operation_setting.GetIdentityVerificationSetting()
	if !setting.Enabled || !setting.PersonalEnabled {
		return common.NewMessage("Enable personal real-name verification in the security settings")
	}
	if strings.TrimSpace(setting.Endpoint) == "" {
		return common.NewMessage("Configure the personal verification endpoint in the security settings")
	}
	switch err := checkIdentityBindingKey(); {
	case err == nil:
		return nil
	case errors.Is(err, errIdentityBindingKeyMissing):
		return common.NewMessage("Set IDENTITY_VERIFICATION_SECRET on the server before requiring real-name verification")
	case errors.Is(err, model.ErrIdentityKeyUnconfirmed):
		return common.NewMessage("The real-name verification key does not match the database or has not been confirmed for existing records")
	default:
		return common.NewMessage("The real-name verification key could not be checked")
	}
}

func checkIdentityBindingKey() error {
	secret := os.Getenv("IDENTITY_VERIFICATION_SECRET")
	if secret == "" {
		return errIdentityBindingKeyMissing
	}
	digest := common.GenerateHMACWithKey([]byte(secret), "identity-binding-key-confirmation")
	return model.ConfirmIdentityBindingKey(digest, os.Getenv("IDENTITY_VERIFICATION_LEGACY_KEY_CONFIRMED") == "true")
}

// NormalizeIdentityName trims and normalizes a real name. Only letters, spaces
// and the common name separators are accepted.
func NormalizeIdentityName(name string) (string, error) {
	name = strings.ReplaceAll(name, "\u3000", " ")
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		return "", ErrIdentityInputInvalid
	}
	runes := []rune(name)
	if len(runes) < 2 || len(runes) > 64 {
		return "", ErrIdentityInputInvalid
	}
	for _, char := range runes {
		switch {
		case unicode.IsLetter(char):
		case char == ' ' || char == '·' || char == '•' || char == '・' || char == '-':
		default:
			return "", ErrIdentityInputInvalid
		}
	}
	return name, nil
}

// NormalizeEnterpriseName trims and normalizes a company name.
func NormalizeEnterpriseName(name string) (string, error) {
	name = strings.ReplaceAll(name, "\u3000", " ")
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		return "", ErrIdentityInputInvalid
	}
	runes := []rune(name)
	if len(runes) < 2 || len(runes) > 128 {
		return "", ErrIdentityInputInvalid
	}
	for _, char := range runes {
		switch {
		case unicode.IsLetter(char), unicode.IsDigit(char):
		case strings.ContainsRune(" ·-&()（）", char):
		default:
			return "", ErrIdentityInputInvalid
		}
	}
	return name, nil
}

// NormalizeCreditCode validates and normalizes an 18-character unified social
// credit code.
func NormalizeCreditCode(code string) (string, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if err := ValidateUnifiedSocialCreditCode(code); err != nil {
		return "", err
	}
	return code, nil
}

// ValidateUnifiedSocialCreditCode checks the character set and check digit of
// an 18-character unified social credit code (GB 32100-2015).
func ValidateUnifiedSocialCreditCode(code string) error {
	if len(code) != 18 {
		return ErrIdentityInputInvalid
	}
	sum := 0
	for i := range 17 {
		index := strings.IndexByte(identityCreditCodeCharset, code[i])
		if index < 0 {
			return ErrIdentityInputInvalid
		}
		sum += index * identityCreditCodeWeights[i]
	}
	check := (31 - sum%31) % 31
	if code[17] != identityCreditCodeCharset[check] {
		return ErrIdentityInputInvalid
	}
	return nil
}

// NormalizeIdentityNumber validates and normalizes an 18-digit mainland China
// resident ID number.
func NormalizeIdentityNumber(idNumber string) (string, error) {
	idNumber = strings.ToUpper(strings.TrimSpace(idNumber))
	if err := ValidateChineseIDNumber(idNumber); err != nil {
		return "", err
	}
	return idNumber, nil
}

// ValidateChineseIDNumber checks the shape, birth date and weighted check digit
// of an 18-digit resident ID number.
func ValidateChineseIDNumber(idNumber string) error {
	if len(idNumber) != 18 {
		return ErrIdentityInputInvalid
	}
	for i, char := range idNumber {
		if i == 17 {
			if (char < '0' || char > '9') && char != 'X' {
				return ErrIdentityInputInvalid
			}
			continue
		}
		if char < '0' || char > '9' {
			return ErrIdentityInputInvalid
		}
	}
	birth, err := time.Parse("20060102", idNumber[6:14])
	if err != nil || birth.Year() < 1900 || birth.After(time.Now()) {
		return ErrIdentityInputInvalid
	}
	weights := []int{7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2}
	checkCodes := "10X98765432"
	sum := 0
	for i := range weights {
		sum += int(idNumber[i]-'0') * weights[i]
	}
	if idNumber[17] != checkCodes[sum%11] {
		return ErrIdentityInputInvalid
	}
	return nil
}

// MaskIdentityName keeps the first rune and masks everything after it.
func MaskIdentityName(name string) string {
	runes := []rune(name)
	if len(runes) == 0 {
		return ""
	}
	if len(runes) == 1 {
		return "*"
	}
	return string(runes[0]) + strings.Repeat("*", len(runes)-1)
}

// MaskEnterpriseName keeps the first two runes and masks the rest.
func MaskEnterpriseName(name string) string {
	runes := []rune(name)
	if len(runes) == 0 {
		return ""
	}
	if len(runes) <= 2 {
		return strings.Repeat("*", len(runes))
	}
	return string(runes[:2]) + strings.Repeat("*", len(runes)-2)
}

// MaskIdentityNumber keeps the first three and last four characters.
func MaskIdentityNumber(idNumber string) string {
	if len(idNumber) <= 7 {
		return strings.Repeat("*", len(idNumber))
	}
	return idNumber[:3] + strings.Repeat("*", len(idNumber)-7) + idNumber[len(idNumber)-4:]
}

// MaskCreditCode keeps the first four and last four characters.
func MaskCreditCode(code string) string {
	if len(code) <= 8 {
		return strings.Repeat("*", len(code))
	}
	return code[:4] + strings.Repeat("*", len(code)-8) + code[len(code)-4:]
}

// IdentityNumberHash returns the keyed dedupe hash of a normalized ID number.
func IdentityNumberHash(idNumber string) string {
	return common.GenerateHMACWithKey(identityHashKey(), idNumber)
}

// CreditCodeHash returns the keyed dedupe hash of a normalized credit code.
func CreditCodeHash(creditCode string) string {
	return common.GenerateHMACWithKey(identityHashKey(), "credit:"+creditCode)
}

func identityHashKey() []byte {
	if secret := os.Getenv("IDENTITY_VERIFICATION_SECRET"); secret != "" {
		return []byte(secret + "|" + identityVerificationHashPurpose)
	}
	return []byte(common.SessionSecret + "|" + identityVerificationHashPurpose)
}

// TestIdentityProvider runs the configured provider once without persisting
// anything. It is used by the administrator connection test.
func TestIdentityProvider(ctx context.Context, input IdentityVerificationInput) (*IdentityProviderOutcome, error) {
	setting := operation_setting.GetIdentityVerificationSetting()
	prepared, err := prepareIdentityInput(setting, input, false)
	if err != nil {
		return nil, err
	}
	config := providerConfigFor(setting, prepared.Type)
	if strings.TrimSpace(config.Endpoint) == "" {
		return nil, ErrIdentityVerificationDisabled
	}
	return callIdentityProvider(ctx, config, prepared.Values)
}

// VerifyIdentityForRegistration performs the personal provider call for a new
// account. Nothing is persisted; the caller stores the result inside the user
// creation transaction.
func VerifyIdentityForRegistration(ctx context.Context, name, idNumber string) (*IdentityVerificationResult, error) {
	if err := checkIdentityBindingKey(); err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	setting := operation_setting.GetIdentityVerificationSetting()
	if !setting.Enabled || !setting.PersonalEnabled {
		return nil, ErrIdentityVerificationDisabled
	}
	prepared, err := prepareIdentityInput(setting, IdentityVerificationInput{
		Type: operation_setting.IdentityVerificationTypePersonal, RealName: name, IdNumber: idNumber,
	}, false)
	if err != nil {
		return nil, err
	}
	owner, err := model.IdentityHashLinkOwner(prepared.IdNumberHash)
	if err != nil {
		return nil, err
	}
	if owner != 0 {
		return nil, ErrIdentityDuplicate
	}
	outcome, err := callIdentityProvider(ctx, providerConfigFor(setting, prepared.Type), prepared.Values)
	if err != nil {
		return nil, err
	}
	return prepared.result(outcome, setting), nil
}

// SubmitIdentityVerification verifies an existing account and persists the
// masked result. Every failed attempt counts towards the configured lockout.
func SubmitIdentityVerification(ctx context.Context, userId int, input IdentityVerificationInput, accessVersion int64) (*IdentityVerificationResult, error) {
	if err := checkIdentityBindingKey(); err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	setting := operation_setting.GetIdentityVerificationSetting()
	if !setting.Enabled {
		return nil, ErrIdentityVerificationDisabled
	}
	if userId <= 0 {
		return nil, ErrIdentityInputInvalid
	}
	prepared, err := prepareIdentityInput(setting, input, true)
	if err != nil {
		return nil, err
	}
	now := common.GetTimestamp()

	var alreadyVerified bool
	var access model.User
	var identityMismatch bool
	if err := model.DB.Transaction(func(tx *gorm.DB) error {
		var err error
		access, err = model.LockAccountAccess(tx, userId)
		if err != nil {
			return err
		}
		if access.Status != common.UserStatusEnabled || access.AccountAccessVersion != accessVersion ||
			(access.ActiveBanID != 0 && access.RequireIdentityID == 0) ||
			(access.RequireIdentityID != 0 && prepared.Type != operation_setting.IdentityVerificationTypePersonal) {
			return model.ErrAccountRestrictionConflict
		}
		record, err := model.EnsureIdentityVerificationWithTx(tx, userId)
		if err != nil {
			return err
		}
		if access.RequireIdentityID == 0 && record.Status == model.IdentityStatusVerified {
			alreadyVerified = true
			return nil
		}
		if err := guardIdentityAttempt(tx, record, setting, now); err != nil {
			return err
		}
		identityMismatch = !prepared.matchesOriginal(record)
		return tx.Model(&model.IdentityVerification{}).Where("id = ?", record.Id).Updates(map[string]any{
			"attempt_count":        record.AttemptCount + 1,
			"attempt_window_start": record.AttemptWindowStart,
		}).Error
	}); err != nil {
		return nil, err
	}
	if alreadyVerified {
		return nil, ErrIdentityAlreadyVerified
	}
	if identityMismatch {
		recordIdentityFailure(ctx, userId, setting)
		return nil, ErrIdentityProviderRejected
	}

	owner, err := prepared.linkOwner()
	if err != nil {
		return nil, err
	}
	if owner != 0 && owner != userId {
		recordIdentityFailure(ctx, userId, setting)
		return nil, ErrIdentityDuplicate
	}

	outcome, err := callIdentityProvider(ctx, providerConfigFor(setting, prepared.Type), prepared.Values)
	if err != nil {
		recordIdentityFailure(ctx, userId, setting)
		return nil, err
	}

	var linkedElsewhere, reauthenticationRequired bool
	if err := model.DB.Transaction(func(tx *gorm.DB) error {
		current, err := model.LockAccountAccess(tx, userId)
		if err != nil {
			return err
		}
		if current.Status != common.UserStatusEnabled || current.AccountAccessVersion != accessVersion ||
			current.RequireIdentityID != access.RequireIdentityID {
			return model.ErrAccountRestrictionConflict
		}
		record, err := model.EnsureIdentityVerificationWithTx(tx, userId)
		if err != nil {
			return err
		}
		if !prepared.matchesOriginal(record) {
			return model.ErrAccountRestrictionConflict
		}
		if current.RequireIdentityID == 0 && record.Status == model.IdentityStatusVerified {
			alreadyVerified = true
			return nil
		}
		owner, err := prepared.linkOwnerWithTx(tx)
		if err != nil {
			return err
		}
		if owner != 0 && owner != userId {
			linkedElsewhere = true
			return nil
		}
		applyVerifiedIdentity(record, prepared, setting, outcome)
		if err := model.SaveIdentityVerificationWithTx(tx, record, true); err != nil {
			return err
		}
		reauthenticationRequired = current.RequireIdentityID != 0 && current.ActiveBanID == 0
		return model.CompletePersonalIdentity(tx, current)
	}); err != nil {
		if errors.Is(err, model.ErrIdentityBindingConflict) {
			return nil, ErrIdentityDuplicate
		}
		return nil, err
	}
	if alreadyVerified {
		return nil, ErrIdentityAlreadyVerified
	}
	if linkedElsewhere {
		recordIdentityFailure(ctx, userId, setting)
		return nil, ErrIdentityDuplicate
	}
	if err := model.PublishUserAuthCache(userId); err != nil {
		if invalidateErr := model.InvalidateUserCache(userId); invalidateErr != nil {
			logger.LogWarn(ctx, common.LogText("identity verification user cache refresh failed user_id=%d error=%s", userId, invalidateErr.Error()))
		}
	}
	result := prepared.result(outcome, setting)
	result.ReauthenticationRequired = reauthenticationRequired
	return result, nil
}

// preparedIdentity holds the normalized fields of one attempt.
type preparedIdentity struct {
	Type                 string
	NameMasked           string
	IdNumberMasked       string
	IdNumberHash         string
	EnterpriseNameMasked string
	CreditCodeMasked     string
	CreditCodeHash       string
	Values               map[string]string
}

func (p *preparedIdentity) nameFingerprint() string {
	name := p.Values["name"]
	if p.Type == operation_setting.IdentityVerificationTypeEnterprise {
		name = p.Values["enterprise_name"]
	}
	return common.GenerateHMACWithKey(identityHashKey(), "name:"+p.Type+":"+name)
}

func (p *preparedIdentity) matchesOriginal(record *model.IdentityVerification) bool {
	switch {
	case record.IdNumberHash != nil:
		if p.Type != operation_setting.IdentityVerificationTypePersonal || p.IdNumberHash != *record.IdNumberHash {
			return false
		}
		if record.NameFingerprint == "" {
			return p.NameMasked == record.NameMasked
		}
	case record.CreditCodeHash != nil:
		if p.Type != operation_setting.IdentityVerificationTypeEnterprise || p.CreditCodeHash != *record.CreditCodeHash {
			return false
		}
		if record.NameFingerprint == "" {
			return p.EnterpriseNameMasked == record.EnterpriseNameMasked
		}
	default:
		return true
	}
	return hmac.Equal([]byte(p.nameFingerprint()), []byte(record.NameFingerprint))
}

func prepareIdentityInput(setting *operation_setting.IdentityVerificationSetting, input IdentityVerificationInput, requireEnabled bool) (*preparedIdentity, error) {
	verificationType := strings.TrimSpace(input.Type)
	if verificationType == "" {
		verificationType = operation_setting.IdentityVerificationTypePersonal
	}
	if requireEnabled && !setting.TypeEnabled(verificationType) {
		return nil, ErrIdentityTypeUnavailable
	}
	if !requireEnabled && verificationType == operation_setting.IdentityVerificationTypeEnterprise && !setting.EnterpriseEnabled {
		return nil, ErrIdentityTypeUnavailable
	}
	if !requireEnabled && verificationType == operation_setting.IdentityVerificationTypePersonal && !setting.PersonalEnabled {
		return nil, ErrIdentityTypeUnavailable
	}
	switch verificationType {
	case operation_setting.IdentityVerificationTypePersonal:
		normalizedName, err := NormalizeIdentityName(input.RealName)
		if err != nil {
			return nil, err
		}
		normalizedNumber, err := NormalizeIdentityNumber(input.IdNumber)
		if err != nil {
			return nil, err
		}
		return &preparedIdentity{
			Type:           verificationType,
			NameMasked:     MaskIdentityName(normalizedName),
			IdNumberMasked: MaskIdentityNumber(normalizedNumber),
			IdNumberHash:   IdentityNumberHash(normalizedNumber),
			Values:         map[string]string{"name": normalizedName, "id_number": normalizedNumber},
		}, nil
	case operation_setting.IdentityVerificationTypeEnterprise:
		normalizedName, err := NormalizeEnterpriseName(input.EnterpriseName)
		if err != nil {
			return nil, err
		}
		normalizedCode, err := NormalizeCreditCode(input.CreditCode)
		if err != nil {
			return nil, err
		}
		values := map[string]string{"enterprise_name": normalizedName, "credit_code": normalizedCode}
		if setting.EnterpriseRequiresLegalRepresentative() {
			legalPersonName, err := NormalizeIdentityName(input.LegalPersonName)
			if err != nil {
				return nil, err
			}
			legalPersonIdNumber, err := NormalizeIdentityNumber(input.LegalPersonIdNumber)
			if err != nil {
				return nil, err
			}
			values["legal_person_name"] = legalPersonName
			values["legal_person_id_number"] = legalPersonIdNumber
		}
		return &preparedIdentity{
			Type:                 verificationType,
			EnterpriseNameMasked: MaskEnterpriseName(normalizedName),
			CreditCodeMasked:     MaskCreditCode(normalizedCode),
			CreditCodeHash:       CreditCodeHash(normalizedCode),
			Values:               values,
		}, nil
	default:
		return nil, ErrIdentityTypeUnavailable
	}
}

func (p *preparedIdentity) linkOwner() (int, error) {
	if p.Type == operation_setting.IdentityVerificationTypeEnterprise {
		return model.CreditCodeLinkOwner(p.CreditCodeHash)
	}
	return model.IdentityHashLinkOwner(p.IdNumberHash)
}

func (p *preparedIdentity) linkOwnerWithTx(tx *gorm.DB) (int, error) {
	if p.Type == operation_setting.IdentityVerificationTypeEnterprise {
		return model.CreditCodeLinkOwnerWithTx(tx, p.CreditCodeHash)
	}
	return model.IdentityHashLinkOwnerWithTx(tx, p.IdNumberHash)
}

func (p *preparedIdentity) result(outcome *IdentityProviderOutcome, setting *operation_setting.IdentityVerificationSetting) *IdentityVerificationResult {
	return &IdentityVerificationResult{
		Type:                 p.Type,
		NameMasked:           p.NameMasked,
		NameFingerprint:      p.nameFingerprint(),
		IdNumberMasked:       p.IdNumberMasked,
		IdNumberHash:         p.IdNumberHash,
		EnterpriseNameMasked: p.EnterpriseNameMasked,
		CreditCodeMasked:     p.CreditCodeMasked,
		CreditCodeHash:       p.CreditCodeHash,
		Provider:             identityProviderLabel(setting),
		RequestId:            outcome.RequestId,
	}
}

func applyVerifiedIdentity(record *model.IdentityVerification, prepared *preparedIdentity, setting *operation_setting.IdentityVerificationSetting, outcome *IdentityProviderOutcome) {
	record.Status = model.IdentityStatusVerified
	record.VerificationType = prepared.Type
	record.NameFingerprint = prepared.nameFingerprint()
	record.Provider = identityProviderLabel(setting)
	record.RequestId = outcome.RequestId
	record.VerifiedAt = common.GetTimestamp()
	record.AttemptCount = 0
	record.AttemptWindowStart = 0
	record.FailureCount = 0
	record.LockedUntil = 0
	if prepared.Type == operation_setting.IdentityVerificationTypeEnterprise {
		record.NameMasked = ""
		record.IdNumberMasked = ""
		record.IdNumberHash = nil
		record.EnterpriseNameMasked = prepared.EnterpriseNameMasked
		record.CreditCodeMasked = prepared.CreditCodeMasked
		record.CreditCodeHash = &prepared.CreditCodeHash
		return
	}
	record.NameMasked = prepared.NameMasked
	record.IdNumberMasked = prepared.IdNumberMasked
	record.IdNumberHash = &prepared.IdNumberHash
	record.EnterpriseNameMasked = ""
	record.CreditCodeMasked = ""
	record.CreditCodeHash = nil
}

// guardIdentityAttempt enforces the lockout and rolling window inside the row
// transaction. It normalizes an expired window in place.
func guardIdentityAttempt(tx *gorm.DB, record *model.IdentityVerification, setting *operation_setting.IdentityVerificationSetting, now int64) error {
	if record.LockedUntil > now {
		return &IdentityRetryError{Err: ErrIdentityVerificationLocked, RetryAfter: record.LockedUntil - now}
	}
	if record.LockedUntil != 0 && record.LockedUntil <= now {
		record.LockedUntil = 0
		record.FailureCount = 0
		if err := tx.Model(&model.IdentityVerification{}).Where("id = ?", record.Id).Updates(map[string]any{
			"locked_until":  0,
			"failure_count": 0,
		}).Error; err != nil {
			return err
		}
	}
	if record.AttemptWindowStart == 0 || record.AttemptWindowStart+identityVerificationWindow <= now {
		record.AttemptWindowStart = now
		record.AttemptCount = 0
	} else if record.AttemptCount >= setting.MaxAttemptsPerHour {
		return &IdentityRetryError{
			Err:        ErrIdentityVerificationRateLimited,
			RetryAfter: record.AttemptWindowStart + identityVerificationWindow - now,
		}
	}
	return nil
}

// recordIdentityFailure increments the failure counter and applies the
// configured lockout. Failure details are never persisted.
func recordIdentityFailure(ctx context.Context, userId int, setting *operation_setting.IdentityVerificationSetting) {
	if err := model.DB.Transaction(func(tx *gorm.DB) error {
		record, err := model.EnsureIdentityVerificationWithTx(tx, userId)
		if err != nil {
			return err
		}
		if record.Status == model.IdentityStatusVerified {
			return nil
		}
		record.FailureCount++
		if setting.LockAfterFailures > 0 && record.FailureCount >= setting.LockAfterFailures {
			record.LockedUntil = common.GetTimestamp() + int64(setting.LockMinutes)*60
			record.FailureCount = 0
		}
		return tx.Save(record).Error
	}); err != nil {
		logger.LogWarn(ctx, common.LogText("identity verification failure counter update failed user_id=%d error=%s", userId, err.Error()))
	}
}

func identityProviderLabel(setting *operation_setting.IdentityVerificationSetting) string {
	if label := strings.TrimSpace(setting.ProviderName); label != "" {
		return label
	}
	if parsed, err := url.Parse(strings.TrimSpace(setting.Endpoint)); err == nil {
		return parsed.Hostname()
	}
	return ""
}

// identityProviderConfig is the effective request mapping for one verification
// type. Transport credentials are shared between types.
type identityProviderConfig struct {
	Endpoint                   string
	ContentType                string
	Headers                    string
	BodyTemplate               string
	DefaultTemplate            string
	SuccessPath                string
	SuccessValues              string
	MessagePath                string
	AllowMultipleSuccessChecks bool
	APIKey                     string
	APIKeyHeader               string
	APIKeyPrefix               string
	SignMode                   string
	SignHeader                 string
	TimestampHeader            string
	SignSecret                 string
	TimeoutSeconds             int
}

func providerConfigFor(setting *operation_setting.IdentityVerificationSetting, verificationType string) identityProviderConfig {
	config := identityProviderConfig{
		Endpoint:        setting.Endpoint,
		ContentType:     setting.ContentType,
		Headers:         setting.Headers,
		BodyTemplate:    setting.BodyTemplate,
		DefaultTemplate: setting.DefaultBodyTemplate(),
		SuccessPath:     setting.SuccessPath,
		SuccessValues:   setting.SuccessValues,
		MessagePath:     setting.MessagePath,
		APIKey:          setting.APIKey,
		APIKeyHeader:    setting.APIKeyHeader,
		APIKeyPrefix:    setting.APIKeyPrefix,
		SignMode:        setting.SignMode,
		SignHeader:      setting.SignHeader,
		TimestampHeader: setting.TimestampHeader,
		SignSecret:      setting.SignSecret,
		TimeoutSeconds:  setting.TimeoutSeconds,
	}
	if verificationType == operation_setting.IdentityVerificationTypeEnterprise {
		config.Endpoint = setting.EnterpriseEndpoint
		config.ContentType = setting.EnterpriseContentType
		config.Headers = setting.EnterpriseHeaders
		config.BodyTemplate = setting.EnterpriseBodyTemplate
		config.DefaultTemplate = setting.DefaultEnterpriseBodyTemplate()
		config.SuccessPath = setting.EnterpriseSuccessPath
		config.AllowMultipleSuccessChecks = true
		config.SuccessValues = setting.EnterpriseSuccessValues
		config.MessagePath = setting.EnterpriseMessagePath
	}
	return config
}

// callIdentityProvider performs one verification call against the configured
// endpoint. It never logs or returns the request body.
func callIdentityProvider(ctx context.Context, config identityProviderConfig, values map[string]string) (*IdentityProviderOutcome, error) {
	endpoint := strings.TrimSpace(config.Endpoint)
	if endpoint == "" {
		return nil, ErrIdentityProviderUnavailable
	}
	requestId := common.NewRequestId()
	timestamp := common.GetTimestamp()
	contentType := config.ContentType
	if contentType == "" {
		contentType = operation_setting.IdentityVerificationContentTypeJSON
	}
	template := config.BodyTemplate
	if strings.TrimSpace(template) == "" {
		template = config.DefaultTemplate
	}
	body, err := renderIdentityBodyTemplate(template, contentType, values, requestId, timestamp)
	if err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	headers, err := identityProviderHeaders(config, contentType, body, requestId, timestamp)
	if err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	timeout := time.Duration(config.TimeoutSeconds) * time.Second
	if timeout <= 0 || timeout > identityVerificationTimeout {
		timeout = 10 * time.Second
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(body))
	if err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	for headerName, headerValue := range headers {
		request.Header.Set(headerName, headerValue)
	}
	request.Header.Set("User-Agent", identityVerificationUserAgent)
	client := &http.Client{
		Timeout: timeout,
		// A redirect could move the request to an unchecked host, so the
		// configured endpoint is authoritative.
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	startedAt := time.Now()
	response, err := client.Do(request)
	if err != nil {
		logger.LogWarn(ctx, common.LogText("identity provider request failed host=%s duration_ms=%d", endpointHost(endpoint), time.Since(startedAt).Milliseconds()))
		return nil, ErrIdentityProviderUnavailable
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(io.LimitReader(response.Body, identityVerificationBodyLimit+1))
	if err != nil || len(payload) > identityVerificationBodyLimit {
		return nil, ErrIdentityProviderUnavailable
	}
	outcome := &IdentityProviderOutcome{HTTPStatus: response.StatusCode, RequestId: requestId}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return nil, ErrIdentityProviderUnavailable
	}
	var decoded any
	if err := common.Unmarshal(payload, &decoded); err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	accepted, err := parseIdentitySuccessValues(config.SuccessValues)
	if err != nil {
		return nil, ErrIdentityProviderUnavailable
	}
	var checks iter.Seq[string]
	if config.AllowMultipleSuccessChecks {
		checks = strings.SplitSeq(config.SuccessPath, ",")
	} else {
		checks = slices.Values([]string{config.SuccessPath})
	}
	for check := range checks {
		path := check
		expectedValues := accepted
		if config.AllowMultipleSuccessChecks {
			if field, expected, ok := strings.Cut(check, "="); ok {
				path = field
				expectedValues = []string{strings.TrimSpace(expected)}
			}
		}
		value, ok := lookupIdentityJSONPath(decoded, path)
		if !ok {
			return nil, ErrIdentityProviderUnavailable
		}
		actual := strings.TrimSpace(identityValueString(value))
		if !slices.ContainsFunc(expectedValues, func(candidate string) bool {
			return strings.EqualFold(actual, candidate)
		}) {
			return nil, ErrIdentityProviderRejected
		}
	}
	outcome.Matched = true
	if message, ok := lookupIdentityJSONPath(decoded, config.MessagePath); ok {
		outcome.ProviderMessage = truncateIdentityText(identityValueString(message), 256)
	}
	return outcome, nil
}

func endpointHost(endpoint string) string {
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return ""
	}
	return parsed.Hostname()
}

func identityProviderHeaders(config identityProviderConfig, contentType, body, requestId string, timestamp int64) (map[string]string, error) {
	headers := map[string]string{}
	if strings.TrimSpace(config.Headers) != "" {
		if err := common.UnmarshalJsonStr(config.Headers, &headers); err != nil {
			return nil, err
		}
	}
	headers["Content-Type"] = contentType
	if header := strings.TrimSpace(config.APIKeyHeader); header != "" && config.APIKey != "" {
		headers[header] = config.APIKeyPrefix + config.APIKey
	}
	if config.SignMode == operation_setting.IdentityVerificationSignModeHMAC {
		if config.SignSecret == "" {
			return nil, ErrIdentityProviderUnavailable
		}
		signature := identitySignature(config.SignSecret, timestamp, requestId, body)
		signHeader := strings.TrimSpace(config.SignHeader)
		if signHeader == "" {
			signHeader = "X-Signature"
		}
		timestampHeader := strings.TrimSpace(config.TimestampHeader)
		if timestampHeader == "" {
			timestampHeader = "X-Timestamp"
		}
		headers[signHeader] = signature
		headers[timestampHeader] = strconv.FormatInt(timestamp, 10)
	}
	return headers, nil
}

func identitySignature(secret string, timestamp int64, requestId, body string) string {
	payload := strconv.FormatInt(timestamp, 10) + "\n" + requestId + "\n" + body
	return common.GenerateHMACWithKey([]byte(secret), payload)
}

// renderIdentityBodyTemplate substitutes the supported placeholders, escaping
// values for the configured content type.
func renderIdentityBodyTemplate(template, contentType string, values map[string]string, requestId string, timestamp int64) (string, error) {
	all := map[string]string{
		"request_id": requestId,
		"timestamp":  strconv.FormatInt(timestamp, 10),
	}
	for key, value := range values {
		all[key] = value
	}
	for key, value := range all {
		escaped := value
		if contentType == operation_setting.IdentityVerificationContentTypeForm {
			escaped = url.QueryEscape(value)
		} else {
			encoded, err := common.Marshal(value)
			if err != nil {
				return "", err
			}
			escaped = strings.TrimSuffix(strings.TrimPrefix(string(encoded), `"`), `"`)
		}
		template = strings.ReplaceAll(template, "{{"+key+"}}", escaped)
	}
	return template, nil
}

func parseIdentitySuccessValues(value string) ([]string, error) {
	values := make([]string, 0, 4)
	for _, part := range strings.Split(value, ",") {
		part = strings.TrimSpace(part)
		if part != "" {
			values = append(values, part)
		}
	}
	if len(values) == 0 {
		return nil, ErrIdentityProviderUnavailable
	}
	return values, nil
}

func lookupIdentityJSONPath(value any, path string) (any, bool) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, false
	}
	current := value
	for _, segment := range strings.Split(path, ".") {
		object, ok := current.(map[string]any)
		if !ok {
			return nil, false
		}
		current, ok = object[segment]
		if !ok {
			return nil, false
		}
	}
	return current, true
}

func identityValueString(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case string:
		return typed
	case bool:
		return strconv.FormatBool(typed)
	case float64:
		if typed == float64(int64(typed)) {
			return strconv.FormatInt(int64(typed), 10)
		}
		return fmt.Sprintf("%v", typed)
	default:
		return fmt.Sprintf("%v", typed)
	}
}

func truncateIdentityText(value string, limit int) string {
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit])
}
