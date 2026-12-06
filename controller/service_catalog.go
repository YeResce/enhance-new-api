package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

type PublicPersonalSubscription struct {
	Id                      int                        `json:"id"`
	Title                   string                     `json:"title"`
	Subtitle                string                     `json:"subtitle"`
	PriceAmount             float64                    `json:"price_amount"`
	Currency                string                     `json:"currency"`
	DurationUnit            string                     `json:"duration_unit"`
	DurationValue           int                        `json:"duration_value"`
	CustomSeconds           int64                      `json:"custom_seconds"`
	TotalAmount             int64                      `json:"total_amount"`
	QuotaResetPeriod        string                     `json:"quota_reset_period"`
	QuotaResetCustomSeconds int64                      `json:"quota_reset_custom_seconds"`
	DisplayConfig           model.ServiceDisplayConfig `json:"display_config"`
}

type PublicTeamService struct {
	Id                int                        `json:"id"`
	Title             string                     `json:"title"`
	Subtitle          string                     `json:"subtitle"`
	PricePerSeat      float64                    `json:"price_per_seat"`
	QuotaPerSeat      int64                      `json:"quota_per_seat"`
	DurationMonths    int                        `json:"duration_months"`
	MinSeats          int                        `json:"min_seats"`
	MaxSeats          int                        `json:"max_seats"`
	SharedPoolEnabled bool                       `json:"shared_pool_enabled"`
	DisplayConfig     model.ServiceDisplayConfig `json:"display_config"`
}

type PublicServiceCatalog struct {
	PersonalSubscriptions []PublicPersonalSubscription             `json:"personal_subscriptions"`
	TeamServices          []PublicTeamService                      `json:"team_services"`
	MarketingDisplay      model.SubscriptionMarketingDisplayConfig `json:"marketing_display"`
}

func publicTeamService(plan *model.TeamPlan) PublicTeamService {
	plan.NormalizeDefaults()
	return PublicTeamService{
		Id:                plan.Id,
		Title:             plan.Title,
		Subtitle:          plan.Subtitle,
		PricePerSeat:      plan.PricePerSeat,
		QuotaPerSeat:      plan.QuotaPerSeat,
		DurationMonths:    plan.DurationMonths,
		MinSeats:          plan.MinSeats,
		MaxSeats:          plan.MaxSeats,
		SharedPoolEnabled: plan.SharedPoolEnabled,
		DisplayConfig:     model.ParseServiceDisplayConfig(plan.DisplayConfig, model.ServiceDisplayTeam),
	}
}

func GetServiceCatalog(c *gin.Context) {
	catalog := PublicServiceCatalog{
		PersonalSubscriptions: []PublicPersonalSubscription{},
		TeamServices:          []PublicTeamService{},
		MarketingDisplay:      model.ParseSubscriptionMarketingDisplayConfig(""),
	}
	common.OptionMapRWMutex.RLock()
	catalog.MarketingDisplay = model.ParseSubscriptionMarketingDisplayConfig(common.OptionMap[model.SubscriptionMarketingDisplayOptionKey])
	common.OptionMapRWMutex.RUnlock()
	if !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiSuccess(c, catalog)
		return
	}

	personalPlans, err := model.ListEnabledSubscriptionPlans()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	teamPlans, err := model.ListEnabledTeamPlans()
	if err != nil {
		common.ApiError(c, err)
		return
	}

	catalog.PersonalSubscriptions = make([]PublicPersonalSubscription, 0, len(personalPlans))
	for _, plan := range personalPlans {
		catalog.PersonalSubscriptions = append(catalog.PersonalSubscriptions, PublicPersonalSubscription{
			Id:                      plan.Id,
			Title:                   plan.Title,
			Subtitle:                plan.Subtitle,
			PriceAmount:             plan.PriceAmount,
			Currency:                plan.Currency,
			DurationUnit:            plan.DurationUnit,
			DurationValue:           plan.DurationValue,
			CustomSeconds:           plan.CustomSeconds,
			TotalAmount:             plan.TotalAmount,
			QuotaResetPeriod:        plan.QuotaResetPeriod,
			QuotaResetCustomSeconds: plan.QuotaResetCustomSeconds,
			DisplayConfig:           model.ParseServiceDisplayConfig(plan.DisplayConfig, model.ServiceDisplayPersonal),
		})
	}
	catalog.TeamServices = make([]PublicTeamService, 0, len(teamPlans))
	for _, plan := range teamPlans {
		catalog.TeamServices = append(catalog.TeamServices, publicTeamService(plan))
	}
	common.ApiSuccess(c, catalog)
}
