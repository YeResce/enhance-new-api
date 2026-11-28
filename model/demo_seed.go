package model

import "github.com/QuantumNous/new-api/common"

// SeedSubscriptionDemoData inserts one sample record of each subscription
// catalog type — a personal plan, a team plan and an add-on pack — so the
// subscription admin console can be reviewed against a fresh database. It runs
// only for an explicitly enabled demo deployment (DEMO_SEED=true) and skips a
// catalog that already holds any record, so it never duplicates or overwrites
// real rows and a restart after the first seed is a no-op.
func SeedSubscriptionDemoData() error {
	inserted := 0

	personalPlanEmpty, err := catalogIsEmpty(&SubscriptionPlan{})
	if err != nil {
		return err
	}
	if personalPlanEmpty {
		plan := SubscriptionPlan{
			Title:              "Demo Monthly Plan",
			Subtitle:           "Sample record inserted by DEMO_SEED",
			PriceAmount:        9.9,
			Currency:           "USD",
			DurationUnit:       SubscriptionDurationMonth,
			DurationValue:      1,
			QuotaResetPeriod:   SubscriptionResetMonthly,
			Enabled:            true,
			TotalAmount:        5_000_000,
			MaxPurchasePerUser: 1,
		}
		plan.NormalizeDefaults()
		if err := DB.Create(&plan).Error; err != nil {
			return err
		}
		InvalidateSubscriptionPlanCache(plan.Id)
		inserted++
	}

	teamPlanCatalogEmpty, err := catalogIsEmpty(&TeamPlan{})
	if err != nil {
		return err
	}
	if teamPlanCatalogEmpty {
		teamPlan := TeamPlan{
			Title:             "Demo Team Plan",
			Subtitle:          "Sample record inserted by DEMO_SEED",
			PricePerSeat:      12,
			QuotaPerSeat:      5_000_000,
			DurationMonths:    1,
			MinSeats:          2,
			MaxSeats:          20,
			SharedPoolEnabled: true,
			GroupRatios:       `{"default":1}`,
			ModelRatios:       "{}",
			ReleaseThreshold:  1_000_000,
			MaxKeysPerMember:  20,
			Enabled:           true,
		}
		if err := teamPlan.Insert(); err != nil {
			return err
		}
		inserted++
	}

	addonPackCatalogEmpty, err := catalogIsEmpty(&TeamQuotaPack{})
	if err != nil {
		return err
	}
	if addonPackCatalogEmpty {
		pack := TeamQuotaPack{
			Name:        "Demo Add-on Pack",
			Description: "Sample record inserted by DEMO_SEED",
			Price:       20,
			Quota:       10_000_000,
			Enabled:     true,
		}
		if err := pack.Insert(); err != nil {
			return err
		}
		inserted++
	}

	if inserted > 0 {
		common.SysLog(common.LogText("inserted %d subscription demo record(s) for development", inserted))
	}
	return nil
}

// catalogIsEmpty reports whether the table behind value holds no row. The demo
// seed only fills a catalog that has never been populated, so administrator
// data is never mixed with sample records.
func catalogIsEmpty(value any) (bool, error) {
	var count int64
	if err := DB.Model(value).Count(&count).Error; err != nil {
		return false, err
	}
	return count == 0, nil
}
