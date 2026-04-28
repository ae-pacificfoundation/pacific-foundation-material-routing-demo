import { evaluateRouting } from "./engine.js";

const form = document.querySelector("#routingForm");
const yardOptions = document.querySelector("#yardOptions");
const recommendationTitle = document.querySelector("#recommendationTitle");
const recommendationExplanation = document.querySelector("#recommendationExplanation");
const metricGrid = document.querySelector("#metricGrid");
const routesTable = document.querySelector("#routesTable");
const reviewFlags = document.querySelector("#reviewFlags");
const documentationList = document.querySelector("#documentationList");
const reviewStatus = document.querySelector("#reviewStatus");
const sourceLinks = document.querySelector("#sourceLinks");
const exportButton = document.querySelector("#exportButton");
const resetButton = document.querySelector("#resetButton");
const routePath = document.querySelector("#routePath");

let taxConfig;
let yardsConfig;
let latestDecision;

const defaults = {
  jobState: "ID",
  vendorOriginState: "WA",
  availableYardIds: [],
};

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 3,
});

init();

async function init() {
  const [taxResponse, yardsResponse] = await Promise.all([
    fetch("./src/config/tax-rules.json"),
    fetch("./src/config/yards.json"),
  ]);
  taxConfig = await taxResponse.json();
  yardsConfig = await yardsResponse.json();
  populateStateSelects();
  renderYardOptions();
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  exportButton.addEventListener("click", exportPacket);
  resetButton.addEventListener("click", resetForm);
  resetForm();
}

function populateStateSelects() {
  const routingStateCodes = taxConfig.supportedRoutingStates ?? Object.keys(taxConfig.states);
  const vendorStateCodes = Object.keys(taxConfig.vendorOriginStates ?? taxConfig.states)
    .sort((a, b) => stateName(a).localeCompare(stateName(b)));

  setStateOptions(form.elements.jobState, routingStateCodes);
  setStateOptions(form.elements.manualState, routingStateCodes);
  setStateOptions(form.elements.vendorOriginState, vendorStateCodes);
}

function setStateOptions(select, codes) {
  select.innerHTML = codes
    .map((code) => `<option value="${code}">${code} - ${stateName(code)}</option>`)
    .join("");
}

function stateName(code) {
  return taxConfig.vendorOriginStates?.[code]?.name ?? taxConfig.states?.[code]?.name ?? code;
}

function renderYardOptions() {
  yardOptions.innerHTML = yardsConfig.yards.map((yard) => {
    const checked = defaults.availableYardIds.includes(yard.id) ? "checked" : "";
    const transferTip = `Estimated cost to move materials from ${yard.name} to the selected job state. This feeds the yard route logistics cost.`;
    const handlingTip = `Estimated yard handling, loading, staging, or admin cost for ${yard.name}. This is added to transfer cost for the route logistics total.`;
    return `
      <div class="yard-row" data-yard-id="${yard.id}">
        <label class="check-row">
          <input type="checkbox" name="yardEnabled" value="${yard.id}" ${checked} />
          ${yard.name} (${yard.state})
        </label>
        <label>
          <span class="label-title">
            Transfer
            <span class="inline-tooltip" tabindex="0" data-tooltip="${escapeHtml(transferTip)}">i</span>
          </span>
          <input class="currency-input" inputmode="decimal" name="${yard.id}:transfer" placeholder="e.g. ${formatCurrencyInput(yard.transferCostByJobState[defaults.jobState] ?? 0)}" title="${escapeHtml(transferTip)}" />
        </label>
        <label>
          <span class="label-title">
            Handling
            <span class="inline-tooltip" tabindex="0" data-tooltip="${escapeHtml(handlingTip)}">i</span>
          </span>
          <input class="currency-input" inputmode="decimal" name="${yard.id}:handling" placeholder="e.g. ${formatCurrencyInput(yard.defaultHandlingCost)}" title="${escapeHtml(handlingTip)}" />
        </label>
      </div>
    `;
  }).join("");
  bindCurrencyInputs(yardOptions);
}

function resetForm() {
  form.reset();
  form.elements.jobState.value = defaults.jobState;
  form.elements.vendorOriginState.value = defaults.vendorOriginState;
  form.elements.manualState.value = "OR";
  form.elements.jobName.value = "";
  form.elements.vendorName.value = "";
  form.elements.jobZip.value = "";
  form.elements.orderCategory.value = "construction-materials";
  form.elements.orderValue.value = "";
  form.elements.directShipCost.value = "";
  form.elements.manualName.value = "";
  form.elements.manualTransferCost.value = "";
  form.elements.manualHandlingCost.value = "";
  renderYardOptions();
  bindCurrencyInputs(form);
  update();
}

function updateYardTransferDefaults() {
  for (const input of yardOptions.querySelectorAll(".currency-input")) {
    if (input.dataset.touched !== "true") input.value = "";
  }
}

yardOptions.addEventListener("input", (event) => {
  if (event.target.matches("input")) {
    event.target.dataset.touched = "true";
  }
});

form.elements.jobState?.addEventListener?.("change", updateYardTransferDefaults);

function collectInput() {
  const selectedYards = Array.from(form.querySelectorAll("input[name='yardEnabled']:checked"))
    .map((item) => item.value);
  const routeOverrides = yardsConfig.yards.map((yard) => ({
    routeId: yard.id,
    transferCost: readNumber(`${yard.id}:transfer`),
    handlingCost: readNumber(`${yard.id}:handling`),
    available: selectedYards.includes(yard.id),
  }));
  const sellerTaxRateRaw = form.elements.sellerTaxRate.value;

  return {
    jobState: form.elements.jobState.value,
    jobName: form.elements.jobName.value.trim(),
    jobZip: form.elements.jobZip.value.trim(),
    vendorName: form.elements.vendorName.value.trim(),
    orderValue: readNumber("orderValue"),
    orderCategory: form.elements.orderCategory.value,
    vendorOriginState: form.elements.vendorOriginState.value,
    sellerCollectsTax: form.elements.sellerCollectsTax.value === "true",
    sellerTaxRate: sellerTaxRateRaw === "" ? undefined : Number(sellerTaxRateRaw) / 100,
    transportMode: form.elements.transportMode.value,
    directShipCost: readNumber("directShipCost"),
    projectType: form.elements.projectType.value,
    proofOfOutOfStateDelivery: form.elements.proofOfOutOfStateDelivery.checked,
    availableYardIds: selectedYards,
    routeOverrides,
    manualRoute: {
      enabled: form.elements.manualEnabled.checked,
      name: form.elements.manualName.value,
      shipToState: form.elements.manualState.value,
      transferCost: readNumber("manualTransferCost"),
      handlingCost: readNumber("manualHandlingCost"),
    },
    accountingOverride: {
      status: form.elements.overrideStatus.value,
      reason: form.elements.overrideReason.value.trim(),
    },
  };
}

function readNumber(name) {
  const value = parseCurrencyInput(form.elements[name]?.value ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function bindCurrencyInputs(scope = document) {
  for (const input of scope.querySelectorAll(".currency-input")) {
    if (input.dataset.currencyBound === "true") continue;
    input.dataset.currencyBound = "true";
    input.addEventListener("focus", () => {
      input.value = unformatCurrencyInput(input.value);
      input.select();
    });
    input.addEventListener("blur", () => {
      input.value = formatCurrencyInput(parseCurrencyInput(input.value));
      update();
    });
  }
}

function parseCurrencyInput(value) {
  const normalized = String(value).replace(/[$,\s]/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function unformatCurrencyInput(value) {
  const parsed = parseCurrencyInput(value);
  return parsed ? String(parsed) : "";
}

function formatCurrencyInput(value) {
  return currency.format(Math.max(0, Number(value) || 0));
}

function update() {
  updateYardTransferDefaults();
  try {
    latestDecision = evaluateRouting(collectInput(), taxConfig, yardsConfig);
    renderDecision(latestDecision);
  } catch (error) {
    recommendationTitle.textContent = "Input issue";
    recommendationExplanation.textContent = error.message;
  }
}

function renderDecision(decision) {
  const rec = decision.recommendation;
  recommendationTitle.textContent = rec.route.name;
  routePath.innerHTML = rec.routePath.map((step) => `<span>${escapeHtml(step)}</span>`).join("<b>-></b>");
  recommendationExplanation.textContent = rec.explanation;
  reviewStatus.textContent = decision.reviewRequired ? "Accounting review" : "Low review load";
  reviewStatus.style.background = decision.reviewRequired ? "rgba(255, 243, 216, 0.24)" : "rgba(224, 240, 231, 0.24)";

  const logisticsTooltip = rec.route.isDirect
    ? `Recommended route logistics are the direct-to-job cost: ${currency.format(rec.route.transferCost)}.`
    : `Recommended route logistics are Transfer ${currency.format(rec.route.transferCost)} plus Handling ${currency.format(rec.route.handlingCost)} for ${rec.route.name}. Direct-to-job cost only affects the Direct to job row unless that route wins.`;
  const metricItems = [
    {
      label: "Total expected",
      value: currency.format(rec.totalExpectedCost),
      tooltip: `Recommended route total: order value ${currency.format(decision.input.orderValue)} plus tax exposure ${currency.format(rec.totalTaxExposure)} plus logistics ${currency.format(rec.logisticsCost)}.`,
    },
    {
      label: "Tax exposure",
      value: currency.format(rec.totalTaxExposure),
      tooltip: `Estimated tax for the recommended route: invoice tax ${currency.format(rec.vendorSalesTax)} plus net use-tax exposure ${currency.format(rec.netUseTaxExposure)} after available credit.`,
    },
    {
      label: "Logistics",
      value: currency.format(rec.logisticsCost),
      tooltip: logisticsTooltip,
    },
  ];
  metricGrid.innerHTML = [
    ...metricItems,
  ].map((item) => `
    <div class="metric has-tooltip" tabindex="0" data-tooltip="${escapeHtml(item.tooltip)}" title="${escapeHtml(item.tooltip)}">
      <span class="metric-label">${escapeHtml(item.label)} <span class="help-tip" aria-hidden="true">i</span></span>
      <strong>${escapeHtml(item.value)}</strong>
    </div>
  `).join("");

  routesTable.innerHTML = decision.routes.map((item) => `
    <tr class="${item.route.id === rec.route.id ? "best-row" : ""}">
      <td>
        <strong>${item.route.name}</strong><br />
        <span>${item.route.shipToState} ship-to, ${percent.format(item.vendorSalesTaxRate)} invoice rate</span>
      </td>
      <td>${currency.format(item.vendorSalesTax)}</td>
      <td>${currency.format(item.netUseTaxExposure)}</td>
      <td title="${escapeHtml(item.route.isDirect ? "Direct-to-job cost for this route." : "Transfer plus handling for this yard route.")}">${currency.format(item.logisticsCost)}</td>
      <td>${currency.format(item.totalExpectedCost)}</td>
    </tr>
  `).join("");

  const visibleFlags = visibleReviewFlags(rec.flags, decision.accountingOverride?.status);
  reviewFlags.innerHTML = visibleFlags.length
    ? visibleFlags.map((item) => `
      <div class="flag ${item.severity}">
        <strong>${escapeHtml(flagTitle(item.code))}</strong><br />
        ${escapeHtml(item.message)}
      </div>
    `).join("")
    : `<div class="flag info">No primary review flag to show for this recommendation.</div>`;

  documentationList.innerHTML = rec.documentation.map((item) => `<li>${item}</li>`).join("");
  sourceLinks.innerHTML = decision.sourceUrls
    .map((url) => `<a href="${url}" target="_blank" rel="noreferrer">${new URL(url).hostname}</a>`)
    .join("");
}

function flagTitle(code) {
  const titles = {
    HIGH_VALUE_ORDER: "High-value order",
    CROSSES_STATE_LINES: "Cross-state route",
    MISSING_DELIVERY_PROOF: "Missing delivery proof",
    SELLER_NO_TAX: "Seller is not collecting tax",
    OREGON_NON_OR_JOB: "Oregon route for non-Oregon job",
    SPECIAL_PROJECT_TYPE: "Special project type",
    USE_TAX_EXPOSURE: "Use-tax exposure remains",
    ZERO_VENDOR_TAX_TAXABLE_STATE: "Zero vendor tax in taxable state",
    VENDOR_ORIGIN_TRACKED: "Vendor origin tracked",
    TAX_SAVINGS_REVIEW: "Tax savings need review",
    LOW_INVOICE_TAX_NOT_TOTAL_TAX: "Low invoice tax is not total tax",
    ASSET_ORDER: "Asset / equipment order",
  };
  return titles[code] ?? code
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function visibleReviewFlags(flags, overrideStatus) {
  const nonInfo = flags.filter((item) => item.severity !== "info");
  if (overrideStatus && overrideStatus !== "none") {
    const high = nonInfo.filter((item) => item.severity === "high");
    return high.length ? high.slice(0, 1) : nonInfo.slice(0, 1);
  }
  return nonInfo;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function exportPacket() {
  if (!latestDecision) return;
  const payload = JSON.stringify(latestDecision, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `material-routing-decision-${Date.now()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
