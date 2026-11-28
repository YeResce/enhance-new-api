package model

import (
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/cachex"
	"github.com/samber/hot"
	"gorm.io/gorm"
)

// Team plan field conventions (TEAM_SUBSCRIPTION_PLAN.md §6.1, §6.5).
// First phase supports balance payment only; online payment ids are reserved.

type TeamPlan struct {
	Id int `json:"id"`

	Title         string `json:"title" gorm:"type:varchar(128);not null"`
	Subtitle      string `json:"subtitle" gorm:"type:varchar(255);default:''"`
	DisplayConfig string `json:"display_config" gorm:"type:text"`

	// USD price per seat per month.
	PricePerSeat float64 `json:"price_per_seat" gorm:"type:decimal(10,6);not null;default:0"`

	// Base quota granted per seat each cycle, in quota units.
	QuotaPerSeat int64 `json:"quota_per_seat" gorm:"type:bigint;not null;default:0"`

	// Fixed to 1 month in the first phase.
	DurationMonths int `json:"duration_months" gorm:"type:int;not null;default:1"`

	MinSeats int `json:"min_seats" gorm:"type:int;not null;default:1"`
	// 0 = unlimited seats.
	MaxSeats int `json:"max_seats" gorm:"type:int;not null;default:0"`

	// When true the plan may run in shared pool mode (§5.3).
	SharedPoolEnabled bool `json:"shared_pool_enabled"`

	// JSON: channel group -> absolute ratio. Groups not listed are unusable.
	GroupRatios string `json:"group_ratios" gorm:"type:text"`
	// JSON: model -> absolute ratio, overrides the group ratio.
	ModelRatios string `json:"model_ratios" gorm:"type:text"`
	// JSON array of model names; empty = all; trailing * prefix match (§6.3).
	AllowedModels string `json:"allowed_models" gorm:"type:text"`

	// Standard token threshold for seat release; 0 = never lock (§4.6).
	ReleaseThreshold int64 `json:"release_threshold" gorm:"type:bigint;not null;default:1000000"`

	MaxKeysPerMember int `json:"max_keys_per_member" gorm:"type:int;not null;default:20"`

	Enabled   bool `json:"enabled" gorm:"default:true"`
	SortOrder int  `json:"sort_order" gorm:"type:int;default:0"`

	StripePriceId         string `json:"stripe_price_id" gorm:"type:varchar(128);default:''"`
	CreemProductId        string `json:"creem_product_id" gorm:"type:varchar(128);default:''"`
	WaffoPancakeProductId string `json:"waffo_pancake_product_id" gorm:"type:varchar(128);default:''"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (p *TeamPlan) BeforeCreate(tx *gorm.DB) error {
	now := common.GetTimestamp()
	p.CreatedAt = now
	p.UpdatedAt = now
	return nil
}

func (p *TeamPlan) BeforeUpdate(tx *gorm.DB) error {
	p.UpdatedAt = common.GetTimestamp()
	return nil
}

func (p *TeamPlan) NormalizeDefaults() {
	if p.DisplayConfig == "" {
		p.DisplayConfig = DefaultServiceDisplayConfigJSON(ServiceDisplayTeam)
	}
	if p.DurationMonths <= 0 {
		p.DurationMonths = 1
	}
	if p.MinSeats <= 0 {
		p.MinSeats = 1
	}
	if p.MaxKeysPerMember <= 0 {
		p.MaxKeysPerMember = 20
	}
	if p.ReleaseThreshold < 0 {
		p.ReleaseThreshold = 0
	}
}

// Validate checks admin supplied pricing configuration; it guards against an
// absolute group ratio below zero and empty titles (§15 risk).
func (p *TeamPlan) Validate() error {
	if len(p.Title) == 0 || len(p.Title) > 128 {
		return common.NewMessage("Plan title is required (max 128 characters)")
	}
	if p.PricePerSeat < 0 {
		return common.NewMessage("Price per seat cannot be negative")
	}
	if p.QuotaPerSeat < 0 {
		return common.NewMessage("Quota per seat cannot be negative")
	}
	if p.MaxSeats != 0 && p.MaxSeats < p.MinSeats {
		return common.NewMessage("Max seats cannot be smaller than min seats")
	}
	if err := ValidateServiceDisplayConfig(p.DisplayConfig, ServiceDisplayTeam); err != nil {
		return err
	}
	groupRatios, err := p.GetGroupRatios()
	if err != nil {
		return common.NewMessage("Group ratios must be a valid JSON object")
	}
	for group, ratio := range groupRatios {
		if group == "" {
			return common.NewMessage("Group ratios contain an empty group name")
		}
		if ratio < 0 {
			return common.NewMessage("Group ratio cannot be negative")
		}
	}
	if _, err := p.GetModelRatios(); err != nil {
		return common.NewMessage("Model ratios must be a valid JSON object")
	}
	if _, err := p.GetAllowedModels(); err != nil {
		return common.NewMessage("Allowed models must be a valid JSON array")
	}
	return nil
}

func (p *TeamPlan) GetGroupRatios() (map[string]float64, error) {
	ratios := make(map[string]float64)
	if p.GroupRatios == "" {
		return ratios, nil
	}
	if err := common.UnmarshalJsonStr(p.GroupRatios, &ratios); err != nil {
		return nil, err
	}
	return ratios, nil
}

func (p *TeamPlan) GetModelRatios() (map[string]float64, error) {
	ratios := make(map[string]float64)
	if p.ModelRatios == "" {
		return ratios, nil
	}
	if err := common.UnmarshalJsonStr(p.ModelRatios, &ratios); err != nil {
		return nil, err
	}
	return ratios, nil
}

func (p *TeamPlan) GetAllowedModels() ([]string, error) {
	if p.AllowedModels == "" {
		return nil, nil
	}
	var models []string
	if err := common.UnmarshalJsonStr(p.AllowedModels, &models); err != nil {
		return nil, err
	}
	return models, nil
}

// HasGroup reports whether the group is configured in the plan snapshot.
func (p *TeamPlan) HasGroup(group string) bool {
	if group == "" {
		return false
	}
	ratios, err := p.GetGroupRatios()
	if err != nil {
		return false
	}
	_, ok := ratios[group]
	return ok
}

// ModelAllowed matches exact names and trailing-* prefixes (§6.3).
func (p *TeamPlan) ModelAllowed(modelName string) bool {
	models, err := p.GetAllowedModels()
	if err != nil {
		return false
	}
	if len(models) == 0 {
		return true
	}
	for _, allowed := range models {
		if allowed == modelName {
			return true
		}
		if suffix, ok := strings.CutSuffix(allowed, "*"); ok && suffix != "" {
			if strings.HasPrefix(modelName, suffix) {
				return true
			}
		}
	}
	return false
}

type TeamQuotaPack struct {
	Id int `json:"id"`

	Name        string `json:"name" gorm:"type:varchar(128);not null"`
	Description string `json:"description" gorm:"type:varchar(255);default:''"`

	// USD price; quota in quota units, permanent validity, non refundable.
	Price float64 `json:"price" gorm:"type:decimal(10,6);not null;default:0"`
	Quota int64   `json:"quota" gorm:"type:bigint;not null;default:0"`

	Enabled   bool `json:"enabled" gorm:"default:true"`
	SortOrder int  `json:"sort_order" gorm:"type:int;default:0"`

	CreatedAt int64 `json:"created_at" gorm:"bigint"`
	UpdatedAt int64 `json:"updated_at" gorm:"bigint"`
}

func (p *TeamQuotaPack) BeforeCreate(tx *gorm.DB) error {
	now := common.GetTimestamp()
	p.CreatedAt = now
	p.UpdatedAt = now
	return nil
}

func (p *TeamQuotaPack) BeforeUpdate(tx *gorm.DB) error {
	p.UpdatedAt = common.GetTimestamp()
	return nil
}

var (
	ErrTeamPlanNotFound = errors.New("team plan not found")
	ErrTeamPackNotFound = errors.New("team quota pack not found")
)

const teamPlanCacheNamespace = "new-api:team_plan:v1"

var (
	teamPlanCacheOnce sync.Once
	teamPlanCache     *cachex.HybridCache[TeamPlan]
)

func teamPlanCacheTTL() time.Duration {
	ttlSeconds := common.GetEnvOrDefault("TEAM_PLAN_CACHE_TTL", 300)
	if ttlSeconds <= 0 {
		ttlSeconds = 300
	}
	return time.Duration(ttlSeconds) * time.Second
}

func teamPlanCacheCapacity() int {
	capacity := common.GetEnvOrDefault("TEAM_PLAN_CACHE_CAP", 5000)
	if capacity <= 0 {
		capacity = 5000
	}
	return capacity
}

func getTeamPlanCache() *cachex.HybridCache[TeamPlan] {
	teamPlanCacheOnce.Do(func() {
		teamPlanCache = cachex.NewHybridCache[TeamPlan](cachex.HybridCacheConfig[TeamPlan]{
			Namespace: cachex.Namespace(teamPlanCacheNamespace),
			Redis:     common.RDB,
			RedisEnabled: func() bool {
				return common.RedisEnabled && common.RDB != nil
			},
			RedisCodec: cachex.JSONCodec[TeamPlan]{},
			Memory: func() *hot.HotCache[string, TeamPlan] {
				return hot.NewHotCache[string, TeamPlan](hot.LRU, teamPlanCacheCapacity()).
					WithTTL(teamPlanCacheTTL()).
					WithJanitor().
					Build()
			},
		})
	})
	return teamPlanCache
}

func teamPlanCacheKey(id int) string {
	if id <= 0 {
		return ""
	}
	return strconv.Itoa(id)
}

// InvalidateTeamPlanCache drops a plan written on this node and tells other
// nodes to drop their copies (§11.2).
func InvalidateTeamPlanCache(planId int) {
	if planId <= 0 {
		return
	}
	cache := getTeamPlanCache()
	_, _ = cache.DeleteMany([]string{teamPlanCacheKey(planId)})
	BumpSyncTopic(SyncTopicTeamPlans)
}

// PurgeTeamPlanCache drops every cached plan so the next reads reload them
// from the database. Registered as the team_plans sync topic reload callback.
func PurgeTeamPlanCache() error {
	return getTeamPlanCache().Purge()
}

// GetTeamPlanById reads through the hybrid cache; cache misses load from the
// database and repopulate it.
func GetTeamPlanById(id int) (*TeamPlan, error) {
	if id <= 0 {
		return nil, ErrTeamPlanNotFound
	}
	key := teamPlanCacheKey(id)
	if cached, found, err := getTeamPlanCache().Get(key); err == nil && found {
		cached.NormalizeDefaults()
		return &cached, nil
	}
	var plan TeamPlan
	if err := DB.First(&plan, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamPlanNotFound
		}
		return nil, err
	}
	plan.NormalizeDefaults()
	_ = getTeamPlanCache().SetWithTTL(key, plan, teamPlanCacheTTL())
	return &plan, nil
}

// getTeamPlanByIdTx reads a plan inside a transaction, bypassing the cache:
// purchase decisions need the committed row and the transaction-scoped
// connection (the global DB would starve on a single-connection test pool).
func getTeamPlanByIdTx(tx *gorm.DB, id int) (*TeamPlan, error) {
	if tx == nil {
		return GetTeamPlanById(id)
	}
	var plan TeamPlan
	if err := tx.First(&plan, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamPlanNotFound
		}
		return nil, err
	}
	plan.NormalizeDefaults()
	return &plan, nil
}

// ListEnabledTeamPlans returns purchasable plans for the marketplace.
func ListEnabledTeamPlans() ([]*TeamPlan, error) {
	var plans []*TeamPlan
	err := DB.Where("enabled = ?", true).Order("sort_order, id").Find(&plans).Error
	return plans, err
}

func ListAllTeamPlans() ([]*TeamPlan, error) {
	var plans []*TeamPlan
	err := DB.Order("sort_order, id").Find(&plans).Error
	return plans, err
}

func (p *TeamPlan) Insert() error {
	p.NormalizeDefaults()
	if err := p.Validate(); err != nil {
		return err
	}
	if err := DB.Create(p).Error; err != nil {
		return err
	}
	InvalidateTeamPlanCache(p.Id)
	return nil
}

func (p *TeamPlan) Update() error {
	p.NormalizeDefaults()
	if err := p.Validate(); err != nil {
		return err
	}
	if err := DB.Save(p).Error; err != nil {
		return err
	}
	InvalidateTeamPlanCache(p.Id)
	return nil
}

func DeleteTeamPlan(id int) error {
	res := DB.Delete(&TeamPlan{}, "id = ?", id)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrTeamPlanNotFound
	}
	InvalidateTeamPlanCache(id)
	return nil
}

func GetTeamQuotaPackById(id int) (*TeamQuotaPack, error) {
	if id <= 0 {
		return nil, ErrTeamPackNotFound
	}
	var pack TeamQuotaPack
	if err := DB.First(&pack, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamPackNotFound
		}
		return nil, err
	}
	return &pack, nil
}

func getTeamQuotaPackByIdTx(tx *gorm.DB, id int) (*TeamQuotaPack, error) {
	if tx == nil {
		return GetTeamQuotaPackById(id)
	}
	var pack TeamQuotaPack
	if err := tx.First(&pack, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrTeamPackNotFound
		}
		return nil, err
	}
	return &pack, nil
}

func ListEnabledTeamQuotaPacks() ([]*TeamQuotaPack, error) {
	var packs []*TeamQuotaPack
	err := DB.Where("enabled = ?", true).Order("sort_order, id").Find(&packs).Error
	return packs, err
}

func ListAllTeamQuotaPacks() ([]*TeamQuotaPack, error) {
	var packs []*TeamQuotaPack
	err := DB.Order("sort_order, id").Find(&packs).Error
	return packs, err
}

func (p *TeamQuotaPack) Insert() error {
	if len(p.Name) == 0 || len(p.Name) > 128 {
		return common.NewMessage("Pack name is required (max 128 characters)")
	}
	if p.Price < 0 || p.Quota < 0 {
		return common.NewMessage("Pack price and quota cannot be negative")
	}
	return DB.Create(p).Error
}

func (p *TeamQuotaPack) Update() error {
	if len(p.Name) == 0 || len(p.Name) > 128 {
		return common.NewMessage("Pack name is required (max 128 characters)")
	}
	if p.Price < 0 || p.Quota < 0 {
		return common.NewMessage("Pack price and quota cannot be negative")
	}
	return DB.Save(p).Error
}

func DeleteTeamQuotaPack(id int) error {
	res := DB.Delete(&TeamQuotaPack{}, "id = ?", id)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrTeamPackNotFound
	}
	return nil
}
