package common

import "strings"

// TeamPlanInfo is the relay-facing projection of the frozen team plan
// snapshot (TEAM_SUBSCRIPTION_PLAN.md §6.2–§6.4). Token authentication builds
// it from the cached team runtime; the pricing helper consumes it to apply
// the plan's absolute ratios and model whitelist.
type TeamPlanInfo struct {
	PlanId        int                `json:"plan_id"`
	PlanTitle     string             `json:"plan_title"`
	SharedPool    bool               `json:"shared_pool"`
	GroupRatios   map[string]float64 `json:"group_ratios"`
	ModelRatios   map[string]float64 `json:"model_ratios"`
	AllowedModels []string           `json:"allowed_models"`
	// MemberModelLimits is the comma-separated member scope; empty inherits
	// the plan whitelist.
	MemberModelLimits string `json:"member_model_limits"`
}

func matchModelPattern(pattern string, modelName string) bool {
	if pattern == modelName {
		return true
	}
	if suffix, ok := strings.CutSuffix(pattern, "*"); ok && suffix != "" {
		return strings.HasPrefix(modelName, suffix)
	}
	return false
}

// ModelAllowed matches the plan whitelist against the model name: empty
// whitelist allows everything; entries match exactly or as trailing-*
// prefixes (§6.3).
func (p *TeamPlanInfo) ModelAllowed(modelName string) bool {
	if p == nil || len(p.AllowedModels) == 0 {
		return true
	}
	for _, allowed := range p.AllowedModels {
		if matchModelPattern(allowed, modelName) {
			return true
		}
	}
	return false
}

// MemberModelAllowed applies the member model scope (comma-separated list,
// same semantics as token model limits).
func (p *TeamPlanInfo) MemberModelAllowed(modelName string) bool {
	if p == nil || p.MemberModelLimits == "" {
		return true
	}
	for entry := range strings.SplitSeq(p.MemberModelLimits, ",") {
		entry = strings.TrimSpace(entry)
		if entry != "" && matchModelPattern(entry, modelName) {
			return true
		}
	}
	return false
}

// ModelAllowedFor applies the plan whitelist first, then the member scope
// (§6.3: 生效范围 = 套餐白名单 ∩ 成员模型范围 ∩ token 模型限制).
func (p *TeamPlanInfo) ModelAllowedFor(modelName string) bool {
	return p.ModelAllowed(modelName) && p.MemberModelAllowed(modelName)
}
