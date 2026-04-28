import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { evaluateRouting, type RoutingInput } from "../src/engine.ts";

const taxConfig = JSON.parse(await fs.readFile(new URL("../src/config/tax-rules.json", import.meta.url), "utf8"));
const yardsConfig = JSON.parse(await fs.readFile(new URL("../src/config/yards.json", import.meta.url), "utf8"));

function baseInput(overrides: Partial<RoutingInput> = {}): RoutingInput {
  return {
    jobName: "Idaho job",
    jobZip: "83702",
    vendorName: "Vendor",
    jobState: "ID",
    orderValue: 190000,
    orderCategory: "construction-materials",
    vendorOriginState: "WA",
    sellerCollectsTax: true,
    transportMode: "owned-truck",
    directShipCost: 6500,
    projectType: "commercial",
    proofOfOutOfStateDelivery: true,
    availableYardIds: ["WA_YARD", "OR_GRESHAM", "OR_RUFUS", "ID_YARD"],
    accountingOverride: { status: "none", reason: "" },
    ...overrides,
  };
}

test("Idaho 190k scenario can choose Oregon on logistics without erasing Idaho use-tax exposure", () => {
  const decision = evaluateRouting(baseInput(), taxConfig, yardsConfig);
  assert.equal(decision.recommendation.route.id, "OR_RUFUS");
  assert.equal(decision.recommendation.vendorSalesTax, 0);
  assert.equal(decision.recommendation.netUseTaxExposure, 11400);
  assert.equal(decision.recommendation.totalTaxExposure, 11400);
  assert.deepEqual(decision.recommendation.routePath, ["Vendor", "OR Yard - Rufus", "Idaho job (83702)"]);
  assert.ok(decision.reviewRequired);
  assert.ok(decision.recommendation.flags.some((item) => item.code === "OREGON_NON_OR_JOB"));
});

test("Idaho direct route credits seller-collected Idaho tax against use-tax exposure", () => {
  const decision = evaluateRouting(baseInput({ availableYardIds: [] }), taxConfig, yardsConfig);
  assert.equal(decision.recommendation.route.id, "DIRECT_JOB");
  assert.equal(decision.recommendation.vendorSalesTax, 11400);
  assert.equal(decision.recommendation.netUseTaxExposure, 0);
  assert.equal(decision.recommendation.totalTaxExposure, 11400);
});

test("Seller not collecting tax creates buyer-side use-tax exposure", () => {
  const decision = evaluateRouting(baseInput({
    sellerCollectsTax: false,
    availableYardIds: [],
    directShipCost: 0,
  }), taxConfig, yardsConfig);
  assert.equal(decision.recommendation.vendorSalesTax, 0);
  assert.equal(decision.recommendation.netUseTaxExposure, 11400);
  assert.ok(decision.recommendation.flags.some((item) => item.code === "SELLER_NO_TAX"));
});

test("Washington outbound route requires documentation when job is out of state", () => {
  const decision = evaluateRouting(baseInput({
    availableYardIds: ["WA_YARD"],
    proofOfOutOfStateDelivery: false,
    directShipCost: 20000,
  }), taxConfig, yardsConfig);
  const waRoute = decision.routes.find((item) => item.route.id === "WA_YARD");
  assert.ok(waRoute);
  assert.ok(waRoute?.documentation.some((item) => item.includes("trip sheet")));
  assert.ok(waRoute?.flags.some((item) => item.code === "MISSING_DELIVERY_PROOF"));
});

test("Oregon job with Oregon routing has no general sales/use tax exposure in base config", () => {
  const decision = evaluateRouting(baseInput({
    jobState: "OR",
    orderValue: 24000,
    sellerCollectsTax: true,
    directShipCost: 2500,
    availableYardIds: ["OR_GRESHAM"],
  }), taxConfig, yardsConfig);
  assert.equal(decision.recommendation.route.id, "OR_GRESHAM");
  assert.equal(decision.recommendation.totalTaxExposure, 0);
});

test("Small in-state commercial order avoids high-value review flag", () => {
  const decision = evaluateRouting(baseInput({
    jobState: "WA",
    orderValue: 12000,
    vendorOriginState: "WA",
    directShipCost: 300,
    availableYardIds: [],
  }), taxConfig, yardsConfig);
  assert.equal(decision.reviewReasons.some((item) => item.includes("at or above")), false);
  assert.equal(decision.recommendation.flags.some((item) => item.code === "HIGH_VALUE_ORDER"), false);
});

test("Vendor origin supports all 50 states without changing destination/use-state tax math", () => {
  assert.equal(Object.keys(taxConfig.vendorOriginStates).length, 50);
  const decision = evaluateRouting(baseInput({ vendorOriginState: "NY" }), taxConfig, yardsConfig);
  const direct = decision.routes.find((item) => item.route.id === "DIRECT_JOB");
  assert.equal(direct?.vendorSalesTax, 11400);
  assert.match(decision.recommendation.explanation, /New York/);
  assert.ok(decision.recommendation.flags.some((item) => item.code === "VENDOR_ORIGIN_TRACKED"));
});

test("Asset category is supported and flagged for accounting interpretation", () => {
  const decision = evaluateRouting(baseInput({ orderCategory: "asset" }), taxConfig, yardsConfig);
  assert.ok(decision.recommendation.flags.some((item) => item.code === "ASSET_ORDER"));
  assert.match(decision.recommendation.explanation, /asset\/equipment/);
});
