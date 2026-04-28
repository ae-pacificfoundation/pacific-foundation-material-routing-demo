export type USStateCode =
  | "AL" | "AK" | "AZ" | "AR" | "CA" | "CO" | "CT" | "DE" | "FL" | "GA"
  | "HI" | "ID" | "IL" | "IN" | "IA" | "KS" | "KY" | "LA" | "ME" | "MD"
  | "MA" | "MI" | "MN" | "MS" | "MO" | "MT" | "NE" | "NV" | "NH" | "NJ"
  | "NM" | "NY" | "NC" | "ND" | "OH" | "OK" | "OR" | "PA" | "RI" | "SC"
  | "SD" | "TN" | "TX" | "UT" | "VT" | "VA" | "WA" | "WV" | "WI" | "WY";

export type StateCode = "WA" | "OR" | "ID" | "CA" | "HI" | "UT" | "WY" | "MT";

export type ProjectType =
  | "commercial"
  | "federal"
  | "tribal"
  | "agricultural"
  | "production"
  | "resale"
  | "customer-exempt";

export type TransportMode = "owned-truck" | "third-party" | "vendor-direct";
export type OverrideStatus = "none" | "approved" | "rejected" | "needs documentation" | "tax advice required";
export type OrderCategory = "construction-materials" | "asset";

export interface TaxStateRule {
  name: string;
  baseSalesTaxRate: number;
  useTaxRate: number;
  hasGeneralSalesTax: boolean;
  creditForOtherStateTax: boolean;
  rateNote: string;
  sourceUrl: string;
}

export interface TaxRulesConfig {
  effectiveDate: string;
  disclaimer: string;
  thresholds: {
    highValueOrder: number;
    taxSavingsReview: number;
    riskReviewScore: number;
  };
  supportedRoutingStates: StateCode[];
  states: Record<StateCode, TaxStateRule>;
  vendorOriginStates: Record<USStateCode, { name: string }>;
  documentationRules: Record<string, string[]>;
}

export interface Yard {
  id: string;
  name: string;
  state: StateCode;
  defaultHandlingCost: number;
  transferCostByJobState: Record<StateCode, number>;
}

export interface YardsConfig {
  yards: Yard[];
}

export interface RouteOverride {
  routeId: string;
  transferCost?: number;
  handlingCost?: number;
  available?: boolean;
}

export interface ManualRouteInput {
  enabled: boolean;
  name: string;
  shipToState: StateCode;
  transferCost: number;
  handlingCost: number;
}

export interface RoutingInput {
  jobName?: string;
  jobZip?: string;
  vendorName?: string;
  jobState: StateCode;
  orderValue: number;
  orderCategory: OrderCategory;
  materialType?: string;
  vendorOriginState: USStateCode;
  sellerCollectsTax: boolean;
  sellerTaxRate?: number;
  transportMode: TransportMode;
  directShipCost: number;
  projectType: ProjectType;
  proofOfOutOfStateDelivery: boolean;
  availableYardIds: string[];
  routeOverrides?: RouteOverride[];
  manualRoute?: ManualRouteInput;
  accountingOverride?: {
    status: OverrideStatus;
    reason: string;
  };
}

export interface CandidateRoute {
  id: string;
  name: string;
  shipToState: StateCode;
  isDirect: boolean;
  handlingCost: number;
  transferCost: number;
}

export interface ReviewFlag {
  code: string;
  severity: "info" | "review" | "high";
  message: string;
  weight: number;
}

export interface RouteEvaluation {
  route: CandidateRoute;
  vendorSalesTaxRate: number;
  vendorSalesTax: number;
  useTaxRate: number;
  useTaxBeforeCredit: number;
  taxCredit: number;
  netUseTaxExposure: number;
  totalTaxExposure: number;
  logisticsCost: number;
  totalExpectedCost: number;
  purchaseCashOutlay: number;
  documentation: string[];
  flags: ReviewFlag[];
  riskScore: number;
  explanation: string;
  routePath: string[];
}

export interface DecisionPacket {
  generatedAt: string;
  input: RoutingInput;
  recommendation: RouteEvaluation;
  routes: RouteEvaluation[];
  assumptions: string[];
  sourceUrls: string[];
  accountingOverride: RoutingInput["accountingOverride"];
  reviewRequired: boolean;
  reviewReasons: string[];
}

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const flag = (code: string, severity: ReviewFlag["severity"], message: string, weight: number): ReviewFlag => ({
  code,
  severity,
  message,
  weight,
});

export function buildCandidateRoutes(input: RoutingInput, yardsConfig: YardsConfig): CandidateRoute[] {
  const overrides = new Map((input.routeOverrides ?? []).map((item) => [item.routeId, item]));
  const routes: CandidateRoute[] = [
    {
      id: "DIRECT_JOB",
      name: `Direct to ${input.jobState} job`,
      shipToState: input.jobState,
      isDirect: true,
      handlingCost: 0,
      transferCost: Math.max(0, input.directShipCost || 0),
    },
  ];

  for (const yard of yardsConfig.yards) {
    if (!input.availableYardIds.includes(yard.id)) continue;
    const override = overrides.get(yard.id);
    if (override?.available === false) continue;
    routes.push({
      id: yard.id,
      name: yard.name,
      shipToState: yard.state,
      isDirect: false,
      handlingCost: Math.max(0, override?.handlingCost ?? yard.defaultHandlingCost),
      transferCost: Math.max(0, override?.transferCost ?? yard.transferCostByJobState[input.jobState] ?? 0),
    });
  }

  if (input.manualRoute?.enabled && input.manualRoute.name.trim()) {
    routes.push({
      id: "MANUAL_ROUTE",
      name: input.manualRoute.name.trim(),
      shipToState: input.manualRoute.shipToState,
      isDirect: false,
      handlingCost: Math.max(0, input.manualRoute.handlingCost || 0),
      transferCost: Math.max(0, input.manualRoute.transferCost || 0),
    });
  }

  return routes;
}

export function evaluateRoute(input: RoutingInput, route: CandidateRoute, config: TaxRulesConfig): RouteEvaluation {
  const shipToRule = config.states[route.shipToState];
  const jobRule = config.states[input.jobState];
  const orderValue = Math.max(0, input.orderValue || 0);
  const vendorSalesTaxRate = input.sellerCollectsTax
    ? Math.max(0, input.sellerTaxRate ?? shipToRule.baseSalesTaxRate)
    : 0;
  const vendorSalesTax = money(orderValue * vendorSalesTaxRate);
  const useTaxBeforeCredit = money(orderValue * jobRule.useTaxRate);
  const taxCredit = jobRule.creditForOtherStateTax ? Math.min(vendorSalesTax, useTaxBeforeCredit) : 0;
  const netUseTaxExposure = money(Math.max(0, useTaxBeforeCredit - taxCredit));
  const totalTaxExposure = money(vendorSalesTax + netUseTaxExposure);
  const logisticsCost = money(route.transferCost + route.handlingCost);
  const totalExpectedCost = money(orderValue + totalTaxExposure + logisticsCost);
  const purchaseCashOutlay = money(orderValue + vendorSalesTax + logisticsCost);
  const documentation = buildDocumentationList(input, route, config);
  const flags = buildReviewFlags(input, route, config, vendorSalesTax, netUseTaxExposure);
  const riskScore = Math.min(100, flags.reduce((sum, item) => sum + item.weight, 0));
  const explanation = buildExplanation(input, route, config, totalTaxExposure, netUseTaxExposure, logisticsCost);
  const routePath = buildRoutePath(input, route);

  return {
    route,
    vendorSalesTaxRate,
    vendorSalesTax,
    useTaxRate: jobRule.useTaxRate,
    useTaxBeforeCredit,
    taxCredit: money(taxCredit),
    netUseTaxExposure,
    totalTaxExposure,
    logisticsCost,
    totalExpectedCost,
    purchaseCashOutlay,
    documentation,
    flags,
    riskScore,
    explanation,
    routePath,
  };
}

export function evaluateRouting(input: RoutingInput, taxConfig: TaxRulesConfig, yardsConfig: YardsConfig): DecisionPacket {
  const routes = buildCandidateRoutes(input, yardsConfig)
    .map((route) => evaluateRoute(input, route, taxConfig))
    .sort((a, b) => a.totalExpectedCost - b.totalExpectedCost || a.riskScore - b.riskScore);

  if (routes.length === 0) {
    throw new Error("At least one route is required.");
  }

  const directRoute = routes.find((item) => item.route.id === "DIRECT_JOB");
  const lowestInvoiceTax = Math.min(...routes.map((item) => item.vendorSalesTax));
  const enhancedRoutes = routes.map((item) => {
    const flags = [...item.flags];
    if (
      directRoute &&
      directRoute.vendorSalesTax - item.vendorSalesTax >= taxConfig.thresholds.taxSavingsReview &&
      item.netUseTaxExposure > 0
    ) {
      flags.push(
        flag(
          "TAX_SAVINGS_REVIEW",
          "high",
          "Invoice tax appears lower than direct shipment, but use-tax exposure remains. Accounting should approve treatment before relying on savings.",
          20,
        ),
      );
    }
    if (item.vendorSalesTax === lowestInvoiceTax && item.netUseTaxExposure > 0) {
      flags.push(
        flag(
          "LOW_INVOICE_TAX_NOT_TOTAL_TAX",
          "review",
          "Low invoice tax does not mean low total tax; expected use-tax exposure is included in the compliant cost.",
          8,
        ),
      );
    }
    const riskScore = Math.min(100, flags.reduce((sum, reviewFlag) => sum + reviewFlag.weight, 0));
    return { ...item, flags, riskScore };
  }).sort((a, b) => a.totalExpectedCost - b.totalExpectedCost || a.riskScore - b.riskScore);

  const recommendation = enhancedRoutes[0];
  const reviewReasons = Array.from(new Set(recommendation.flags
    .filter((item) => item.severity !== "info")
    .map((item) => item.message)));
  const reviewRequired =
    recommendation.riskScore >= taxConfig.thresholds.riskReviewScore ||
    reviewReasons.length > 0 ||
    (input.accountingOverride?.status && input.accountingOverride.status !== "none");

  return {
    generatedAt: new Date().toISOString(),
    input,
    recommendation,
    routes: enhancedRoutes,
    assumptions: [
      "MVP supports construction materials and asset/equipment routing estimates; accounting owns final asset tax treatment.",
      "Rates use editable configuration and may be state-base assumptions unless accounting updates local rates.",
      "Compliant cost includes estimated sales tax paid plus estimated use-tax exposure, net of available credit.",
      "Oregon routing is not treated as tax-free when materials are ultimately used or stored in a taxable state.",
    ],
    sourceUrls: Array.from(new Set([
      taxConfig.states[input.jobState].sourceUrl,
      taxConfig.states[input.vendorOriginState as StateCode]?.sourceUrl,
      ...enhancedRoutes.map((item) => taxConfig.states[item.route.shipToState].sourceUrl),
    ].filter(Boolean))),
    accountingOverride: input.accountingOverride ?? { status: "none", reason: "" },
    reviewRequired,
    reviewReasons,
  };
}

function buildReviewFlags(
  input: RoutingInput,
  route: CandidateRoute,
  config: TaxRulesConfig,
  vendorSalesTax: number,
  netUseTaxExposure: number,
): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  const crossesStateLines = route.shipToState !== input.jobState;

  if (input.orderValue >= config.thresholds.highValueOrder) {
    flags.push(flag("HIGH_VALUE_ORDER", "review", `Order value is at or above $${config.thresholds.highValueOrder.toLocaleString()}.`, 15));
  }
  if (crossesStateLines) {
    flags.push(flag("CROSSES_STATE_LINES", "review", "Route crosses state lines and needs delivery/use documentation.", 12));
  }
  if (crossesStateLines && !input.proofOfOutOfStateDelivery) {
    flags.push(flag("MISSING_DELIVERY_PROOF", "high", "No proof of out-of-state delivery is marked available.", 22));
  }
  if (!input.sellerCollectsTax) {
    flags.push(flag("SELLER_NO_TAX", "review", "Seller is not expected to collect tax; buyer-side use tax may need accrual.", 12));
  }
  if (route.shipToState === "OR" && input.jobState !== "OR") {
    flags.push(flag("OREGON_NON_OR_JOB", "high", "Oregon route for a non-Oregon job requires use-tax review; do not treat as automatically exempt.", 24));
  }
  if (input.projectType !== "commercial") {
    flags.push(flag("SPECIAL_PROJECT_TYPE", "high", `Project type '${input.projectType}' needs accounting interpretation.`, 25));
  }
  if (input.orderCategory === "asset") {
    flags.push(flag("ASSET_ORDER", "review", "Asset/equipment orders may need separate capitalization, depreciation, temporary-use, or use-tax treatment.", 14));
  }
  if (netUseTaxExposure > 0) {
    flags.push(flag("USE_TAX_EXPOSURE", "review", `Estimated use-tax exposure remains: $${netUseTaxExposure.toLocaleString()}.`, 10));
  }
  if (vendorSalesTax === 0 && config.states[input.jobState].hasGeneralSalesTax) {
    flags.push(flag("ZERO_VENDOR_TAX_TAXABLE_STATE", "review", "Vendor invoice tax is zero while final use state has sales/use tax.", 10));
  }
  if (input.vendorOriginState !== route.shipToState) {
    const vendorName = config.vendorOriginStates[input.vendorOriginState]?.name ?? input.vendorOriginState;
    flags.push(flag(
      "VENDOR_ORIGIN_TRACKED",
      "info",
      `Vendor origin is ${vendorName}. Default tax math uses the selected ship-to and final-use states, not vendor origin, unless delivery/title terms say otherwise.`,
      2,
    ));
  }

  return flags;
}

function buildDocumentationList(input: RoutingInput, route: CandidateRoute, config: TaxRulesConfig): string[] {
  const docs = new Set<string>(["Vendor quote or invoice", "Estimator route comparison packet"]);
  if (input.vendorOriginState !== route.shipToState) {
    for (const item of config.documentationRules.vendorOrigin) docs.add(item);
  }
  if (route.shipToState !== input.jobState) {
    for (const item of config.documentationRules.outOfStateDelivery) docs.add(item);
  }
  if (route.shipToState === "WA" && input.jobState !== "WA") {
    for (const item of config.documentationRules.washingtonOutbound) docs.add(item);
  }
  if (input.jobState === "ID") {
    for (const item of config.documentationRules.idahoUseTax) docs.add(item);
  }
  if (input.orderValue >= config.thresholds.highValueOrder || input.projectType !== "commercial") {
    for (const item of config.documentationRules.accountingReview) docs.add(item);
  }
  return Array.from(docs);
}

function buildExplanation(
  input: RoutingInput,
  route: CandidateRoute,
  config: TaxRulesConfig,
  totalTaxExposure: number,
  netUseTaxExposure: number,
  logisticsCost: number,
): string {
  const vendorName = config.vendorOriginStates[input.vendorOriginState]?.name ?? input.vendorOriginState;
  const jobLabel = input.jobName?.trim() || `${input.jobState} job`;
  const zipText = input.jobZip?.trim() ? ` ZIP ${input.jobZip.trim()}` : "";
  const itemLabel = input.orderCategory === "asset" ? "asset/equipment" : "construction materials";
  const parts = [
    `${route.name} is evaluated for ${jobLabel}${zipText}: ${itemLabel} delivered to ${route.shipToState} with final use/incorporation in ${input.jobState}.`,
    `Vendor origin is ${vendorName}; default seller tax is modeled from ship-to state unless a manual seller tax rate is entered.`,
    `Expected tax exposure is $${totalTaxExposure.toLocaleString()}, including $${netUseTaxExposure.toLocaleString()} estimated net use tax.`,
    `Candidate yard costs estimate mobilizing from that yard to the jobsite, plus handling.`,
  ];
  if (route.shipToState === "OR" && input.jobState !== "OR") {
    parts.push("The Oregon stop lowers invoice tax but does not automatically remove use-tax exposure in the job state.");
  }
  return parts.join(" ");
}

function buildRoutePath(input: RoutingInput, route: CandidateRoute): string[] {
  const vendor = input.vendorName?.trim() || "Vendor";
  const job = input.jobName?.trim() || "Jobsite";
  const jobWithZip = input.jobZip?.trim() ? `${job} (${input.jobZip.trim()})` : job;
  return route.isDirect ? [vendor, jobWithZip] : [vendor, route.name, jobWithZip];
}
