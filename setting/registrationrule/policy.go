package registrationrule

import (
	"encoding/hex"
	"fmt"
	"math"
	"net/netip"
	"regexp"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

const OptionKey = "CustomRegistrationRules"
const DefaultPolicy = `{"version":1,"enabled":false,"mode":"monitor","rules":[]}`
const MaxBytes = 131072

// Policy is the server contract behind the blocks. Workspace data is presentation
// only; execution always uses this validated tree, never generated JavaScript.
type Policy struct {
	Version int    `json:"version"`
	Enabled bool   `json:"enabled"`
	Mode    string `json:"mode"`
	Rules   []Rule `json:"rules"`
}
type Rule struct {
	ID      string    `json:"id"`
	Name    string    `json:"name"`
	Enabled bool      `json:"enabled"`
	Scope   string    `json:"scope"`
	When    Condition `json:"when"`
	Actions []Action  `json:"actions"`
}
type Condition struct {
	Kind     string            `json:"kind"`
	Field    string            `json:"field,omitempty"`
	Op       string            `json:"op,omitempty"`
	Value    common.RawMessage `json:"value,omitempty"`
	Children []Condition       `json:"children,omitempty"`
}
type Action struct {
	Kind  string `json:"kind"`
	Score int    `json:"score,omitempty"`
}
type Field struct {
	Name      string   `json:"name"`
	Type      string   `json:"type"`
	Operators []string `json:"operators"`
}

var fields = []Field{
	{"ip", "ip", []string{"eq", "in_cidr"}}, {"ip_prefix", "text", []string{"eq"}},
	{"user_agent", "text", []string{"eq", "neq", "contains", "prefix", "suffix", "regex"}},
	{"email_domain", "text", []string{"eq", "neq", "contains", "prefix", "suffix", "regex"}},
	{"fingerprint", "text", []string{"eq"}},
	{"fingerprint_present", "boolean", []string{"eq"}}, {"device_seen", "boolean", []string{"eq"}},
	{"mailbox_registered", "boolean", []string{"eq"}}, {"honeypot_filled", "boolean", []string{"eq"}},
	{"subnet_registrations_1h", "number", []string{"eq", "neq", "gt", "gte", "lt", "lte"}},
	{"verification_age_seconds", "number", []string{"eq", "neq", "gt", "gte", "lt", "lte"}},
	{"builtin_score", "number", []string{"eq", "neq", "gt", "gte", "lt", "lte"}},
}

func Fields() []Field {
	return fields
}

type compiledCondition struct {
	condition Condition
	value     any
	regex     *regexp.Regexp
	prefix    netip.Prefix
	children  []compiledCondition
}
type compiledRule struct {
	rule      Rule
	condition compiledCondition
}
type Compiled struct {
	Policy Policy
	rules  []compiledRule
}
type ConditionResult struct {
	Path      string            `json:"path"`
	Kind      string            `json:"kind"`
	Field     string            `json:"field,omitempty"`
	Matched   bool              `json:"matched"`
	Available bool              `json:"available"`
	Children  []ConditionResult `json:"children,omitempty"`
}
type RuleResult struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Matched   bool            `json:"matched"`
	Condition ConditionResult `json:"condition"`
	Actions   []Action        `json:"actions"`
}
type Result struct {
	Mode           string       `json:"mode"`
	Rules          []RuleResult `json:"rules"`
	Reject         bool         `json:"reject"`
	Challenge      bool         `json:"challenge"`
	DenyInvitation bool         `json:"deny_invitation"`
	AddedScore     int          `json:"added_score"`
}

func strictObject(raw []byte, required, optional []string, target any) error {
	var object map[string]common.RawMessage
	if common.Unmarshal(raw, &object) != nil || object == nil {
		return fmt.Errorf("expected an object")
	}
	for key, value := range object {
		if !slices.Contains(required, key) && !slices.Contains(optional, key) {
			return fmt.Errorf("unknown property: %s", key)
		}
		if strings.TrimSpace(string(value)) == "null" {
			return fmt.Errorf("null property: %s", key)
		}
	}
	for _, key := range required {
		if _, ok := object[key]; !ok {
			return fmt.Errorf("missing property: %s", key)
		}
	}
	if common.Unmarshal(raw, target) != nil {
		return fmt.Errorf("invalid property type")
	}
	return nil
}

func Compile(raw string) (*Compiled, error) {
	if len(raw) > MaxBytes {
		return nil, fmt.Errorf("policy exceeds 128 KiB")
	}
	var policy Policy
	if err := strictObject([]byte(raw), []string{"version", "enabled", "mode", "rules"}, nil, &policy); err != nil {
		return nil, err
	}
	if policy.Version != 1 {
		return nil, fmt.Errorf("unsupported rule version")
	}
	if !slices.Contains([]string{"monitor", "enforce"}, policy.Mode) {
		return nil, fmt.Errorf("invalid mode")
	}
	if policy.Rules == nil || len(policy.Rules) > 50 {
		return nil, fmt.Errorf("rules must be an array of at most 50 rules")
	}
	var document struct {
		Rules []common.RawMessage `json:"rules"`
	}
	_ = common.UnmarshalJsonStr(raw, &document)
	compiled := &Compiled{Policy: policy}
	ids := map[string]bool{}
	for i, rule := range policy.Rules {
		if err := strictObject(document.Rules[i], []string{"id", "name", "enabled", "scope", "when", "actions"}, nil, &rule); err != nil {
			return nil, fmt.Errorf("rules[%d]: %w", i, err)
		}
		if len(rule.ID) == 0 || len(rule.ID) > 40 || ids[rule.ID] {
			return nil, fmt.Errorf("rules[%d]: invalid or duplicate id", i)
		}
		for _, char := range rule.ID {
			if !(char >= 'a' && char <= 'z' || char >= '0' && char <= '9' || char == '_' || char == '-') {
				return nil, fmt.Errorf("rules[%d]: invalid id", i)
			}
		}
		ids[rule.ID] = true
		if strings.TrimSpace(rule.Name) == "" || len([]rune(rule.Name)) > 80 {
			return nil, fmt.Errorf("rules[%d]: name must contain 1 to 80 characters", i)
		}
		if !slices.Contains([]string{"register", "verification", "oauth_register"}, rule.Scope) {
			return nil, fmt.Errorf("rules[%d]: invalid scope", i)
		}
		if len(rule.Actions) == 0 || len(rule.Actions) > 4 {
			return nil, fmt.Errorf("rules[%d]: select 1 to 4 actions", i)
		}
		var ruleRaw struct {
			When    common.RawMessage   `json:"when"`
			Actions []common.RawMessage `json:"actions"`
		}
		_ = common.Unmarshal(document.Rules[i], &ruleRaw)
		seen := map[string]bool{}
		for j, action := range rule.Actions {
			if err := strictObject(ruleRaw.Actions[j], []string{"kind"}, []string{"score"}, &action); err != nil {
				return nil, fmt.Errorf("rules[%d].actions[%d]: %w", i, j, err)
			}
			if !slices.Contains([]string{"reject", "challenge", "deny_invitation", "score"}, action.Kind) || seen[action.Kind] {
				return nil, fmt.Errorf("rules[%d]: invalid or duplicate action", i)
			}
			seen[action.Kind] = true
			if action.Kind == "reject" && len(rule.Actions) > 1 {
				return nil, fmt.Errorf("rules[%d]: reject must be the only action", i)
			}
			if action.Kind == "challenge" && rule.Scope == "oauth_register" {
				return nil, fmt.Errorf("rules[%d]: OAuth does not support challenges", i)
			}
			if action.Kind == "score" && (action.Score < 1 || action.Score > 100) || action.Kind != "score" && action.Score != 0 {
				return nil, fmt.Errorf("rules[%d]: invalid risk points", i)
			}
		}
		nodes := 0
		condition, err := compileCondition(ruleRaw.When, 1, &nodes, rule.Scope)
		if err != nil {
			return nil, fmt.Errorf("rules[%d].when: %w", i, err)
		}
		// The policy keeps the normalized conditions, so what is stored and
		// shown to the administrator is exactly what runs.
		rule.When = condition.condition
		compiled.Policy.Rules[i] = rule
		compiled.rules = append(compiled.rules, compiledRule{rule: rule, condition: condition})
	}
	return compiled, nil
}

func compileCondition(raw common.RawMessage, depth int, nodes *int, scope string) (compiledCondition, error) {
	*nodes++
	compiled := compiledCondition{}
	if depth > 5 || *nodes > 32 {
		return compiled, fmt.Errorf("condition exceeds nesting or block limit")
	}
	var c Condition
	if err := strictObject(raw, []string{"kind"}, []string{"field", "op", "value", "children"}, &c); err != nil {
		return compiled, err
	}
	compiled.condition = c
	if slices.Contains([]string{"all", "any", "not"}, c.Kind) {
		if c.Field != "" || c.Op != "" || len(c.Value) > 0 || c.Kind != "not" && len(c.Children) != 2 || c.Kind == "not" && len(c.Children) != 1 {
			return compiled, fmt.Errorf("invalid condition group")
		}
		var group struct {
			Children []common.RawMessage `json:"children"`
		}
		_ = common.Unmarshal(raw, &group)
		for _, child := range group.Children {
			nested, err := compileCondition(child, depth+1, nodes, scope)
			if err != nil {
				return compiled, err
			}
			compiled.children = append(compiled.children, nested)
		}
		compiled.condition.Children = nil
		for _, nested := range compiled.children {
			compiled.condition.Children = append(compiled.condition.Children, nested.condition)
		}
		return compiled, nil
	}
	if c.Kind != "compare" || len(c.Children) != 0 {
		return compiled, fmt.Errorf("unknown condition block")
	}
	index := slices.IndexFunc(fields, func(field Field) bool { return field.Name == c.Field })
	if index < 0 {
		return compiled, fmt.Errorf("unknown field")
	}
	field := fields[index]
	if !slices.Contains(field.Operators, c.Op) {
		return compiled, fmt.Errorf("unsupported operator")
	}
	if c.Field == "verification_age_seconds" && scope != "register" || c.Field == "honeypot_filled" && scope == "oauth_register" {
		return compiled, fmt.Errorf("field unavailable for selected event")
	}
	switch field.Type {
	case "number":
		var value float64
		if len(c.Value) == 0 || common.Unmarshal(c.Value, &value) != nil || value < 0 || value > 9007199254740991 || value != math.Trunc(value) {
			return compiled, fmt.Errorf("expected non-negative safe integer")
		}
		compiled.value = value
	case "boolean":
		var value bool
		if len(c.Value) == 0 || common.Unmarshal(c.Value, &value) != nil {
			return compiled, fmt.Errorf("expected boolean")
		}
		compiled.value = value
	default:
		var value string
		if common.Unmarshal(c.Value, &value) != nil || len(value) == 0 || len(value) > 256 {
			return compiled, fmt.Errorf("expected 1 to 256 bytes of text")
		}
		compiled.value = value
		if c.Op == "regex" {
			expr, err := regexp.Compile(value)
			if err != nil {
				return compiled, fmt.Errorf("invalid RE2 expression")
			}
			compiled.regex = expr
		}
		if c.Op == "in_cidr" {
			prefix, err := netip.ParsePrefix(value)
			if err != nil || prefix.Addr().Is4In6() {
				return compiled, fmt.Errorf("invalid CIDR")
			}
			compiled.prefix = prefix.Masked()
		}
		switch {
		case c.Field == "ip" && c.Op == "eq":
			addr, err := netip.ParseAddr(value)
			if err != nil {
				return compiled, fmt.Errorf("invalid IP")
			}
			compiled.value = addr.Unmap().String()
		case c.Field == "ip_prefix":
			// Subnets seen at runtime are always masked (/24, /64). An unmasked
			// or malformed value could be saved but would never match.
			prefix, err := netip.ParsePrefix(value)
			if err != nil || prefix.Addr().Is4In6() {
				return compiled, fmt.Errorf("invalid subnet")
			}
			compiled.value = prefix.Masked().String()
		case c.Field == "fingerprint":
			// Fingerprints are SHA-256 digests, lowercased when observed.
			if decoded, err := hex.DecodeString(value); err != nil || len(decoded) != 32 {
				return compiled, fmt.Errorf("invalid device fingerprint")
			}
			compiled.value = strings.ToLower(value)
		}
		if normalized, err := common.Marshal(compiled.value); err == nil {
			compiled.condition.Value = common.RawMessage(normalized)
		}
	}
	return compiled, nil
}

func (policy *Compiled) Evaluate(scope string, facts map[string]any) Result {
	result := Result{Mode: policy.Policy.Mode, Rules: []RuleResult{}}
	if !policy.Policy.Enabled {
		return result
	}
	for _, rule := range policy.rules {
		if !rule.rule.Enabled || rule.rule.Scope != scope {
			continue
		}
		condition := rule.condition.evaluate(facts, "when")
		matched := condition.Available && condition.Matched
		result.Rules = append(result.Rules, RuleResult{ID: rule.rule.ID, Name: rule.rule.Name, Matched: matched, Condition: condition, Actions: rule.rule.Actions})
		if !matched {
			continue
		}
		for _, action := range rule.rule.Actions {
			switch action.Kind {
			case "reject":
				result.Reject = true
			case "challenge":
				result.Challenge = true
			case "deny_invitation":
				result.DenyInvitation = true
			case "score":
				result.AddedScore = min(100, result.AddedScore+action.Score)
			}
		}
	}
	return result
}

func (condition compiledCondition) evaluate(facts map[string]any, path string) ConditionResult {
	result := ConditionResult{Path: path, Kind: condition.condition.Kind, Field: condition.condition.Field, Available: true}
	if len(condition.children) > 0 {
		all, any, available := true, false, true
		for i, child := range condition.children {
			value := child.evaluate(facts, fmt.Sprintf("%s.%d", path, i))
			result.Children = append(result.Children, value)
			all = all && value.Available && value.Matched
			any = any || value.Available && value.Matched
			available = available && value.Available
		}
		switch condition.condition.Kind {
		case "all":
			result.Matched = all
			result.Available = available
		case "any":
			result.Matched = any
			result.Available = any || available
		case "not":
			result.Available = available
			result.Matched = available && !result.Children[0].Matched
		}
		return result
	}
	actual, exists := facts[condition.condition.Field]
	result.Available = exists && actual != nil
	if !result.Available {
		return result
	}
	op := condition.condition.Op
	switch value := condition.value.(type) {
	case bool:
		current, ok := actual.(bool)
		result.Available = ok
		result.Matched = ok && current == value
	case float64:
		current, ok := actual.(float64)
		result.Available = ok
		if ok {
			switch op {
			case "eq":
				result.Matched = current == value
			case "neq":
				result.Matched = current != value
			case "gt":
				result.Matched = current > value
			case "gte":
				result.Matched = current >= value
			case "lt":
				result.Matched = current < value
			case "lte":
				result.Matched = current <= value
			}
		}
	case string:
		current, ok := actual.(string)
		result.Available = ok && current != ""
		if !result.Available {
			return result
		}
		switch op {
		case "eq":
			result.Matched = current == value
		case "neq":
			result.Matched = current != value
		case "contains":
			result.Matched = strings.Contains(current, value)
		case "prefix":
			result.Matched = strings.HasPrefix(current, value)
		case "suffix":
			result.Matched = strings.HasSuffix(current, value)
		case "regex":
			result.Matched = condition.regex.MatchString(current)
		case "in_cidr":
			addr, err := netip.ParseAddr(current)
			result.Matched = err == nil && condition.prefix.Contains(addr.Unmap())
		}
	}
	return result
}
