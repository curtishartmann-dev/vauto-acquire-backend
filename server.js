// vAuto Acquire — Simulated Tool Backend
//
// One Express app that implements every tool the AIR Pro agent calls:
// vinsolutions, xtime, vauto, kbb, manheim, dealertrack, dealercom, honda,
// salescal, bdc, twilio, slack.
//
// Responses are synthetic but deterministic: the same VIN or phone always
// returns the same data, so demo conversations are reproducible. Created
// entities (leads, appointments, tasks) are held in process memory and
// readable until the server restarts.

const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
app.use(express.json({ limit: "1mb" }));

// =============================================================
//  Helpers
// =============================================================

function nowIso() { return new Date().toISOString(); }

// Deterministic 32-bit hash of an arbitrary string. Used to seed synthetic
// fields like price, mileage, days-to-sell so the same VIN/phone always
// produces the same answer.
function h32(s) {
  let h = 2166136261;
  s = String(s || "").toUpperCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

// Random-but-deterministic integer in [min, max] from a string seed.
function rangeFrom(s, min, max, salt = "") {
  const hh = h32(s + ":" + salt);
  return min + (hh % (max - min + 1));
}

// Pick from an array deterministically.
function pickFrom(s, arr, salt = "") {
  return arr[h32(s + ":" + salt) % arr.length];
}

// Short id generator. Prefix is a 3-char tag (LED, APT, TSK, etc).
function newId(prefix) {
  return prefix + "-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

function reqId() {
  return "req_" + crypto.randomBytes(6).toString("hex");
}

// Add the request_id to every response for log correlation.
app.use((_req, res, next) => {
  const id = reqId();
  res.set("x-request-id", id);
  res.locals.requestId = id;
  next();
});

// =============================================================
//  Synthetic catalogs and lookup
// =============================================================

const VEHICLES = [
  { year: 2022, make: "Honda",    model: "CR-V",    trim: "EX-L AWD",    bodyStyle: "SUV",    baseMmr: 20650, fuel: "Gasoline" },
  { year: 2021, make: "Toyota",   model: "Tacoma",  trim: "TRD Sport",   bodyStyle: "Truck",  baseMmr: 32400, fuel: "Gasoline" },
  { year: 2020, make: "Toyota",   model: "Camry",   trim: "SE",          bodyStyle: "Sedan",  baseMmr: 17800, fuel: "Gasoline" },
  { year: 2021, make: "Mazda",    model: "CX-5",    trim: "Touring",     bodyStyle: "SUV",    baseMmr: 22500, fuel: "Gasoline" },
  { year: 2019, make: "Ford",     model: "F-150",   trim: "Lariat 4x4",  bodyStyle: "Truck",  baseMmr: 31200, fuel: "Gasoline" },
  { year: 2024, make: "Tesla",    model: "Model Y", trim: "Long Range",  bodyStyle: "SUV",    baseMmr: 39800, fuel: "Electric" },
  { year: 2023, make: "Mercedes", model: "EQS",     trim: "580 4MATIC",  bodyStyle: "Sedan",  baseMmr: 78400, fuel: "Electric" },
  { year: 2017, make: "Honda",    model: "Pilot",   trim: "Elite",       bodyStyle: "SUV",    baseMmr: 21900, fuel: "Gasoline" },
  { year: 2014, make: "Honda",    model: "Civic",   trim: "LX",          bodyStyle: "Sedan",  baseMmr:  6500, fuel: "Gasoline" },
];

const ADVISORS = [
  { id: "ADV-04", name: "D. Aliyah",     bays: "4-6",  evCertified: true,  languages: ["en", "es"] },
  { id: "ADV-07", name: "M. Ortega",     bays: "7-9",  evCertified: false, languages: ["en", "es"] },
  { id: "ADV-01", name: "J. Park",       bays: "1-3",  evCertified: false, languages: ["en"] },
  { id: "ADV-10", name: "R. Williams",   bays: "10-11",evCertified: false, languages: ["en"] },
  { id: "ADV-12", name: "S. Chen",       bays: "12",   evCertified: true,  languages: ["en"] },
];

const SALES_REPS = [
  { id: "REP-001", name: "Andre Bell",     specialties: ["new", "honda", "sedan", "truck"], language: ["en"], senior: true,  active: true },
  { id: "REP-002", name: "Priya Shah",     specialties: ["new", "honda", "suv", "ev"],      language: ["en"], senior: true,  active: true },
  { id: "REP-003", name: "Marcus Holt",    specialties: ["used", "truck", "luxury"],         language: ["en"], senior: false, active: true },
  { id: "REP-004", name: "Lucia Reyes",    specialties: ["used", "suv", "family"],           language: ["en", "es"], senior: false, active: true },
  { id: "REP-005", name: "Brian Tanaka",   specialties: ["new", "ev", "tech"],               language: ["en"], senior: false, active: false },
];

// Recommended-services packages by mileage interval.
const SERVICE_PACKAGES = [
  { interval: 5000,  services: ["Engine oil + filter", "Tire rotation", "Multi-point inspection"], laborHours: 0.6, estTotal: 79 },
  { interval: 15000, services: ["Engine oil + filter", "Tire rotation", "Cabin air filter"], laborHours: 0.8, estTotal: 129 },
  { interval: 30000, services: ["Engine oil + filter", "Tire rotation", "Brake inspection", "Cabin + engine air filters", "Multi-point inspection"], laborHours: 1.4, estTotal: 289 },
  { interval: 60000, services: ["Engine oil + filter", "Tire rotation", "Brake fluid flush", "Transmission service", "Spark plug inspection", "Multi-point inspection"], laborHours: 2.5, estTotal: 549 },
  { interval: 90000, services: ["Engine oil + filter", "Tire rotation", "Coolant flush", "Spark plug replacement", "Differential service", "Brake inspection"], laborHours: 3.2, estTotal: 749 },
];

const HONDA_FINANCE_OFFERS = [
  { model: "CR-V Hybrid", offer: "1.9% APR for 36 months", expires: "2026-05-31", restrictions: "On approved credit, well-qualified buyers" },
  { model: "Civic", offer: "$500 customer cash + 2.9% APR for 60 months", expires: "2026-05-31", restrictions: "OAC, in lieu of other offers" },
  { model: "Pilot", offer: "Lease $499/mo for 36 months, $3,499 due at signing", expires: "2026-05-31", restrictions: "OAC, 12K mi/year" },
  { model: "Accord", offer: "0.9% APR for 24 months", expires: "2026-05-31", restrictions: "OAC, well-qualified buyers" },
];

function vehicleForVin(vin) {
  const base = VEHICLES[h32(vin) % VEHICLES.length];
  const year = base.year;
  const ageYears = Math.max(1, 2026 - year);
  const mileage = ageYears * rangeFrom(vin, 8500, 14500, "miles");
  return {
    vin: vin.toUpperCase(),
    year, make: base.make, model: base.model, trim: base.trim, bodyStyle: base.bodyStyle, fuel: base.fuel,
    mileage,
    baseMmr: base.baseMmr,
    color: pickFrom(vin, ["Crystal Black Pearl","Lunar Silver","Pearl White","Modern Steel","Radiant Red","Obsidian Black","Sonic Gray","Soul Red"], "color"),
    licensePlate: pickFrom(vin, ["GA","FL","TN","AL","SC"], "lp") + "-" + (h32(vin + "lp") % 9000 + 1000),
  };
}

function customerForPhone(phone) {
  const seed = phone.replace(/\D/g, "");
  if (!seed) return null;
  const firstNames = ["Jennifer","Robert","Linda","David","Tony","Karen","Sarah","Michael","Aisha","Carlos","Megan","Devon","Priya","Eduardo","Jasmine"];
  const lastNames  = ["Thompson","Patel","Hernandez","Williams","Murray","Wong","Jackson","Foster","Khan","Reyes","Ortiz","Green","Bennett","Kim","O'Connor"];
  return {
    customerId: "CUST-" + (h32(seed) % 9000000 + 1000000),
    firstName: pickFrom(seed, firstNames, "fn"),
    lastName: pickFrom(seed, lastNames, "ln"),
    phone,
    email: null,        // populated only if explicitly captured
    zip: String(30000 + (h32(seed) % 199)),
    tags: pickFrom(seed, [["loyal","service"],["lease-maturing"],["browser"],[],["service-only"]], "tags"),
    assignedAdvisorId: pickFrom(seed, ADVISORS, "adv").id,
    primaryLanguage: pickFrom(seed, ["en","en","en","es"], "lang"),
    smsConsent: (h32(seed) % 4) !== 0,
  };
}

// =============================================================
//  In-memory state for created/upserted entities
// =============================================================

const STORE = {
  leads: new Map(),         // leadId -> lead
  customers: new Map(),     // customerId -> customer
  serviceAppts: new Map(),  // apptId -> appointment
  salesAppts: new Map(),    // apptId -> appointment
  appraisals: new Map(),    // apprId -> appraisal slot
  notes: [],                // [{ leadId, note, ts }]
  callSummaries: [],        // [{ leadId, summary, ts }]
  tasks: [],                // BDC cross-sell tasks
  smsLog: [],
  slackLog: [],
  notifications: [],
  inventoryAlerts: new Map(), // leadId -> alert
};

// =============================================================
//  Pricing helpers
// =============================================================

function estimateRecon(vin, mileage) {
  const base = 600;
  const mileagePenalty = Math.max(0, Math.floor((mileage - 30000) / 10000)) * 250;
  const noise = rangeFrom(vin, -150, 350, "recon");
  return Math.max(300, base + mileagePenalty + noise);
}

function mmrFor(vin) {
  const v = vehicleForVin(vin);
  const ageYears = Math.max(1, 2026 - v.year);
  const depreciation = Math.min(0.85, ageYears * 0.07 + (v.mileage > 90000 ? 0.15 : 0));
  const noise = rangeFrom(vin, -650, 650, "mmr");
  const value = Math.round(v.baseMmr * (1 - depreciation) + noise);
  return { value, variance: rangeFrom(vin, 320, 580, "mmrvar"), comps: rangeFrom(vin, 18, 64, "comps") };
}

function icoFor(vin) {
  const mmr = mmrFor(vin);
  // ICO typically lands a bit below MMR
  return { offer: Math.max(2500, Math.round(mmr.value * (0.92 + ((h32(vin) % 50) / 1000)))), expiresInDays: 7 };
}

function liveMarketFor(makeModelTrim, zip) {
  const seed = (makeModelTrim || "") + ":" + (zip || "30062");
  const daysSupply = rangeFrom(seed, 12, 75, "ds");
  const demandRatio = (rangeFrom(seed, 80, 145, "dr") / 100).toFixed(2);
  const avgRetail = rangeFrom(seed, 18000, 48000, "retail");
  const profitTimeBands = ["Bronze","Silver","Gold","Platinum"];
  const profitTime = daysSupply < 20 ? "Platinum" : daysSupply < 35 ? "Gold" : daysSupply < 55 ? "Silver" : "Bronze";
  return { daysSupply, demandRatio: parseFloat(demandRatio), avgRetailPrice: avgRetail, profitTimeScore: profitTime, profitTimeBands };
}

function acquireScoreFor(vin) {
  const v = vehicleForVin(vin);
  const mmr = mmrFor(vin);
  const market = liveMarketFor(v.make + " " + v.model + " " + v.trim, "30062");
  const reconCost = estimateRecon(vin, v.mileage);
  // Hot if low days-supply + manageable recon; Pass if high-mileage + high-supply.
  const scoreNum = (60 - market.daysSupply) - Math.max(0, reconCost - 1500) / 50 + (v.mileage > 100000 ? -25 : 0);
  let verdict = "pass", offer = 0, predictedGross = 0;
  if (scoreNum > 25) { verdict = "hot"; offer = Math.round(mmr.value * 0.95 / 100) * 100; predictedGross = market.avgRetailPrice - offer - reconCost - 2000; }
  else if (scoreNum > 5) { verdict = "warm"; offer = Math.round(mmr.value * 0.92 / 100) * 100; predictedGross = market.avgRetailPrice - offer - reconCost - 2000; }
  else if (v.fuel === "Electric" && market.daysSupply < 30) { verdict = "wholesale_flip"; offer = Math.round(mmr.value * 0.97 / 100) * 100; predictedGross = Math.round(mmr.value * 0.04); }
  return { verdict, suggestedOffer: offer, predictedGrossDollars: Math.max(0, predictedGross), predictedDaysToSell: market.daysSupply, confidence: 0.7 + (h32(vin) % 25) / 100 };
}

// =============================================================
//  Health + index
// =============================================================

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "vauto-acquire-backend", uptimeSec: Math.round(process.uptime()), now: nowIso() });
});

app.get("/", (_req, res) => {
  res.json({
    service: "vAuto Acquire — Simulated Tool Backend",
    version: "1.0.0",
    docs: "/openapi.json",
    health: "/health",
    endpoints: 28,
    note: "All responses are synthetic but deterministic per VIN/phone. State held in process memory; resets on restart.",
  });
});

// Serve OpenAPI as static if file exists alongside server.js.
app.get("/openapi.json", (_req, res) => {
  const p = path.join(__dirname, "openapi.json");
  if (fs.existsSync(p)) res.sendFile(p);
  else res.status(404).json({ error: "openapi.json not found" });
});

// =============================================================
//  VinSolutions (CRM)
// =============================================================

app.post("/vinsolutions/customers/lookup-by-phone", (req, res) => {
  const { phone } = req.body || {};
  if (!phone) return res.status(400).json({ error: "phone required" });
  const cust = customerForPhone(phone);
  // Generate 1-2 vehicles on file using deterministic VINs
  const vinSeeds = [phone + "v1", phone + "v2"];
  const vehicleCount = (h32(phone) % 2) + 1;
  const vehicles = vinSeeds.slice(0, vehicleCount).map(seed => {
    const vin = "5J6RW" + (h32(seed) % 100000).toString().padStart(5, "0") + "NA0" + (h32(seed + "x") % 10000).toString().padStart(4, "0");
    return vehicleForVin(vin);
  });
  res.json({
    found: true, customer: cust, vehiclesOnFile: vehicles,
    lastVisit: { date: "2026-04-12", type: pickFrom(phone, ["Service","Sales","Service","Service"], "lv") },
  });
});

app.post("/vinsolutions/leads", (req, res) => {
  const body = req.body || {};
  const leadId = body.leadId || newId("LED");
  const existing = STORE.leads.get(leadId) || {};
  const lead = {
    leadId,
    createdAt: existing.createdAt || nowIso(),
    updatedAt: nowIso(),
    firstName: body.firstName ?? existing.firstName ?? null,
    lastName: body.lastName ?? existing.lastName ?? null,
    phone: body.phone ?? existing.phone ?? null,
    email: body.email ?? existing.email ?? null,
    zip: body.zip ?? existing.zip ?? null,
    smsConsent: body.smsConsent ?? existing.smsConsent ?? null,
    source: body.source ?? existing.source ?? "voice",
    interest: body.interest ?? existing.interest ?? null,
    wantsProfile: body.wantsProfile ?? existing.wantsProfile ?? null,
    qualificationScore: existing.qualificationScore ?? null,
    status: body.status ?? existing.status ?? "new",
    tags: Array.from(new Set([...(existing.tags || []), ...(body.tags || [])])),
  };
  STORE.leads.set(leadId, lead);
  res.json(lead);
});

app.post("/vinsolutions/leads/:leadId/call-summary", (req, res) => {
  const { leadId } = req.params;
  const { summary, durationSec, outcome } = req.body || {};
  if (!summary) return res.status(400).json({ error: "summary required" });
  const entry = { leadId, summary, durationSec: durationSec || null, outcome: outcome || null, ts: nowIso() };
  STORE.callSummaries.push(entry);
  res.json({ ok: true, attached: entry });
});

app.post("/vinsolutions/leads/:leadId/note", (req, res) => {
  const { leadId } = req.params;
  const { note, author } = req.body || {};
  if (!note) return res.status(400).json({ error: "note required" });
  const entry = { leadId, note, author: author || "voice-agent", ts: nowIso() };
  STORE.notes.push(entry);
  res.json({ ok: true, note: entry });
});

app.post("/vinsolutions/leads/:leadId/notify-user", (req, res) => {
  const { leadId } = req.params;
  const { recipientRole, recipientId, message, urgency } = req.body || {};
  const entry = { id: newId("NTF"), leadId, recipientRole: recipientRole || "UCM", recipientId: recipientId || null, message: message || "", urgency: urgency || "normal", ts: nowIso() };
  STORE.notifications.push(entry);
  res.json({ ok: true, notification: entry });
});

app.post("/vinsolutions/leads/:leadId/inventory-alert", (req, res) => {
  const { leadId } = req.params;
  const { criteria, channel } = req.body || {};
  const alert = { alertId: newId("ALT"), leadId, criteria: criteria || {}, channel: channel || "sms", createdAt: nowIso(), status: "active" };
  STORE.inventoryAlerts.set(leadId, alert);
  res.json(alert);
});

app.post("/vinsolutions/leads/:leadId/qualify", (req, res) => {
  const { leadId } = req.params;
  const lead = STORE.leads.get(leadId);
  const seed = leadId + (lead?.interest || "") + (lead?.wantsProfile?.budget || "");
  const score = rangeFrom(seed, 35, 96, "qual");
  const segment = score >= 80 ? "Hot" : score >= 60 ? "Warm" : "Cool";
  const reasons = [
    score >= 80 ? "explicit make/model + ready-to-buy timeframe" : "general interest, no firm timeline",
    lead?.smsConsent ? "SMS consent captured" : "no SMS consent",
    lead?.wantsProfile?.budget ? "budget stated" : "budget not stated",
  ];
  if (lead) { lead.qualificationScore = { score, segment, reasons, ts: nowIso() }; STORE.leads.set(leadId, lead); }
  res.json({ leadId, score, segment, reasons });
});

// =============================================================
//  Xtime (Service drive)
// =============================================================

app.post("/xtime/services/recommended", (req, res) => {
  const { vin } = req.body || {};
  if (!vin) return res.status(400).json({ error: "vin required" });
  const v = vehicleForVin(vin);
  const nextInterval = SERVICE_PACKAGES.find(p => p.interval >= (v.mileage % 90000));
  const pkg = nextInterval || SERVICE_PACKAGES[2];
  res.json({
    vin: v.vin, currentMileage: v.mileage,
    nextServiceMileage: Math.ceil(v.mileage / pkg.interval) * pkg.interval,
    recommendedPackage: { milestone: pkg.interval + "-mile service", services: pkg.services, estimatedHours: pkg.laborHours, estimatedTotalDollars: pkg.estTotal },
    recallsOpen: (h32(vin) % 7 === 0) ? [{ id: "TSB-2024-0418", title: "Airbag inflator inspection", priority: "high" }] : [],
  });
});

app.post("/xtime/slots/search", (req, res) => {
  const { serviceType, preferredWindow, vin, evCertifiedOnly } = req.body || {};
  const startDate = new Date();
  const slots = [];
  const advisors = (evCertifiedOnly ? ADVISORS.filter(a => a.evCertified) : ADVISORS);
  for (let d = 1; d <= 7 && slots.length < 6; d++) {
    const date = new Date(startDate.getTime() + d * 86400000);
    const day = date.toISOString().slice(0, 10);
    const hours = preferredWindow === "morning" ? [8, 9, 10] : preferredWindow === "afternoon" ? [13, 14, 15] : [9, 11, 14];
    for (const hr of hours) {
      const adv = advisors[(h32((vin || "") + day + hr) % advisors.length)];
      slots.push({ slotId: newId("SLT"), date: day, time: String(hr).padStart(2, "0") + ":00", advisorId: adv.id, advisorName: adv.name, durationMinutes: 60, serviceType: serviceType || "scheduled-maintenance" });
      if (slots.length >= 6) break;
    }
  }
  res.json({ slots, totalFound: slots.length });
});

app.post("/xtime/appointments", (req, res) => {
  const { vin, customerId, slotId, advisorId, services, requestLoaner, addOnAppraisal, customerName, customerPhone } = req.body || {};
  if (!vin) return res.status(400).json({ error: "vin required" });
  const apptId = newId("APT");
  const appt = {
    apptId, vin: vin.toUpperCase(), customerId: customerId || null, slotId: slotId || null,
    advisorId: advisorId || ADVISORS[0].id, services: services || ["Scheduled maintenance"],
    customerName: customerName || null, customerPhone: customerPhone || null,
    requestLoaner: !!requestLoaner, loanerStatus: "not-requested",
    addOnAppraisal: !!addOnAppraisal,
    status: "confirmed", createdAt: nowIso(),
    estimatedCheckIn: new Date(Date.now() + 86400000).toISOString().slice(0, 16) + ":00",
  };
  STORE.serviceAppts.set(apptId, appt);
  res.json(appt);
});

app.post("/xtime/appointments/:apptId/loaner", (req, res) => {
  const { apptId } = req.params;
  const appt = STORE.serviceAppts.get(apptId);
  if (!appt) return res.status(404).json({ error: "appointment not found" });
  // Free for ~70% of requests, otherwise unavailable.
  const available = (h32(apptId) % 10) < 7;
  appt.loanerStatus = available ? "reserved" : "unavailable";
  appt.loanerVehicle = available ? { class: "Compact SUV", make: "Honda", model: "HR-V", reservationId: newId("LNR") } : null;
  STORE.serviceAppts.set(apptId, appt);
  res.json({ apptId, loanerStatus: appt.loanerStatus, loanerVehicle: appt.loanerVehicle });
});

app.post("/xtime/appointments/:apptId/addon-appraisal", (req, res) => {
  const { apptId } = req.params;
  const appt = STORE.serviceAppts.get(apptId);
  if (!appt) return res.status(404).json({ error: "appointment not found" });
  appt.addOnAppraisal = true;
  appt.appraisalSlot = { advisorId: ADVISORS[0].id, durationMinutes: 30, addedAt: nowIso() };
  STORE.serviceAppts.set(apptId, appt);
  res.json({ ok: true, apptId, appraisalSlot: appt.appraisalSlot });
});

app.post("/xtime/appraisals", (req, res) => {
  const { vin, customerId, customerPhone, customerName, preferredWindow } = req.body || {};
  const apprId = newId("APR");
  const slot = {
    apprId, vin: (vin || "").toUpperCase(), customerId: customerId || null,
    customerName: customerName || null, customerPhone: customerPhone || null,
    date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    time: preferredWindow === "morning" ? "09:30" : preferredWindow === "afternoon" ? "14:00" : "11:00",
    advisorId: pickFrom(apprId, ADVISORS, "appr").id,
    durationMinutes: 30, status: "confirmed", createdAt: nowIso(),
  };
  STORE.appraisals.set(apprId, slot);
  res.json(slot);
});

// =============================================================
//  vAuto (Inventory + Acquisition intelligence)
// =============================================================

app.post("/vauto/acquire-score", (req, res) => {
  const { vin } = req.body || {};
  if (!vin) return res.status(400).json({ error: "vin required" });
  const v = vehicleForVin(vin);
  const score = acquireScoreFor(vin);
  res.json({ vin: v.vin, vehicle: { year: v.year, make: v.make, model: v.model, trim: v.trim, mileage: v.mileage }, ...score });
});

app.post("/vauto/live-market", (req, res) => {
  const { make, model, trim, zip } = req.body || {};
  const market = liveMarketFor((make || "") + " " + (model || "") + " " + (trim || ""), zip);
  res.json({ make, model, trim, zip: zip || "30062", ...market });
});

app.post("/vauto/provision-gap", (req, res) => {
  const { rooftopId } = req.body || {};
  const seed = rooftopId || "ROOFTOP-1";
  const gaps = [
    { rank: 1, vehicle: "2022-2024 Honda CR-V EX-L AWD",  inStockCount: 0, idealStock: 6, priority: "P1" },
    { rank: 2, vehicle: "2021-2023 Toyota Tacoma TRD",     inStockCount: 1, idealStock: 4, priority: "P1" },
    { rank: 3, vehicle: "2020-2022 Mazda CX-5 Touring",    inStockCount: 1, idealStock: 3, priority: "P2" },
    { rank: 4, vehicle: "2024-2025 Honda Civic Sport",     inStockCount: 2, idealStock: 5, priority: "P2" },
    { rank: 5, vehicle: "2022-2024 Honda Pilot Touring",   inStockCount: 3, idealStock: 6, priority: "P3" },
  ];
  res.json({ rooftopId: seed, generatedAt: nowIso(), gaps });
});

app.post("/vauto/inventory/match", (req, res) => {
  const { wantsProfile } = req.body || {};
  const seed = JSON.stringify(wantsProfile || {});
  const matches = [];
  for (let i = 0; i < 3; i++) {
    const vin = "5J6RW" + (h32(seed + i) % 100000).toString().padStart(5, "0") + "NA0" + ((h32(seed + i + "z")) % 10000).toString().padStart(4, "0");
    const v = vehicleForVin(vin);
    matches.push({
      stockNumber: "H" + (10000 + (h32(vin) % 9000)),
      vin: v.vin, year: v.year, make: v.make, model: v.model, trim: v.trim,
      color: v.color, mileage: v.mileage,
      listedPrice: Math.round(v.baseMmr * (1.18 + (h32(vin) % 12) / 100)),
      vdpUrl: "https://heritagemotors.com/vdp/" + v.vin.slice(-8),
      matchScore: 0.7 + (h32(vin) % 25) / 100,
    });
  }
  res.json({ matches, totalCount: matches.length });
});

// =============================================================
//  KBB (Pricing + ICO)
// =============================================================

app.post("/kbb/ico", (req, res) => {
  const { vin, mileage, conditionGrade, zip } = req.body || {};
  if (!vin) return res.status(400).json({ error: "vin required" });
  const v = vehicleForVin(vin);
  const ico = icoFor(vin);
  // Eligibility filter: very old or very high-mileage vehicles are ineligible.
  if (v.year < 2008 || (mileage || v.mileage) > 175000) {
    return res.json({ vin: v.vin, eligible: false, reason: "Vehicle outside KBB ICO eligibility (age or mileage)" });
  }
  const cond = conditionGrade || "good";
  const condAdj = { excellent: 1.05, good: 1.0, fair: 0.92, poor: 0.83 }[cond] || 1.0;
  const adjusted = Math.round(ico.offer * condAdj);
  res.json({
    vin: v.vin, eligible: true,
    offerDollars: adjusted,
    expiresAt: new Date(Date.now() + ico.expiresInDays * 86400000).toISOString(),
    offerNumber: "ICO-" + (h32(vin) % 9000000 + 1000000),
    rangeLow: Math.round(adjusted * 0.94), rangeHigh: Math.round(adjusted * 1.07),
    conditionAssumed: cond, mileageAssumed: mileage || v.mileage, zip: zip || "30062",
  });
});

app.post("/kbb/ico/sms", (req, res) => {
  const { offerNumber, customerPhone, customerName } = req.body || {};
  if (!offerNumber || !customerPhone) return res.status(400).json({ error: "offerNumber and customerPhone required" });
  const link = "https://kbb.com/ico/redeem/" + offerNumber.toLowerCase();
  STORE.smsLog.push({ to: customerPhone, body: `Hi ${customerName || ""}, your Heritage Motors instant cash offer is ready: ${link} (expires in 7 days).`, ts: nowIso() });
  res.json({ ok: true, sentTo: customerPhone, link });
});

// =============================================================
//  Manheim (Wholesale)
// =============================================================

app.post("/manheim/mmr", (req, res) => {
  const { vin, radiusMiles } = req.body || {};
  if (!vin) return res.status(400).json({ error: "vin required" });
  const v = vehicleForVin(vin);
  const m = mmrFor(vin);
  res.json({
    vin: v.vin, mmrDollars: m.value, varianceDollars: m.variance,
    comparableSales30d: m.comps, radiusMiles: radiusMiles || 200,
    conditionTier: pickFrom(vin, ["Tier 1 - Clean","Tier 2 - Average","Tier 3 - Rough"], "tier"),
  });
});

// =============================================================
//  Dealertrack (F&I)
// =============================================================

app.post("/dealertrack/payoff", (req, res) => {
  const { vin, lienholderName, lastFourLoan } = req.body || {};
  if (!vin) return res.status(400).json({ error: "vin required" });
  const v = vehicleForVin(vin);
  const m = mmrFor(vin);
  // Synthetic payoff: a fraction of MMR based on years owned.
  const ageFactor = (h32(vin + "owned") % 60) / 100; // 0.00–0.59
  const payoff = Math.max(0, Math.round(m.value * (1.0 + ageFactor) - 4500));
  const goodThrough = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  res.json({
    vin: v.vin, lienholder: lienholderName || pickFrom(vin, ["Honda Financial Services","Toyota Financial","Ally","Capital One Auto","Chase","Delta Community CU"], "lh"),
    lastFourLoan: lastFourLoan || (h32(vin) % 9000 + 1000).toString(),
    payoffDollars: payoff, goodThroughDate: goodThrough,
    perDiemInterestDollars: parseFloat((payoff * 0.00012).toFixed(2)),
  });
});

// =============================================================
//  Dealer.com (Web inventory)
// =============================================================

app.post("/dealercom/inventory/search", (req, res) => {
  const { make, model, bodyStyle, priceMax, priceMin, fuel, mileageMax, color, limit } = req.body || {};
  const seed = [make, model, bodyStyle, priceMax, priceMin, fuel, mileageMax, color].join("|");
  const cap = Math.min(limit || 5, 10);
  const results = [];
  for (let i = 0; i < cap; i++) {
    const vin = "1HGCV" + (h32(seed + i) % 100000).toString().padStart(5, "0") + "NA0" + ((h32(seed + i + "z")) % 10000).toString().padStart(4, "0");
    const v = vehicleForVin(vin);
    if (make && v.make.toLowerCase() !== make.toLowerCase()) continue;
    if (model && !v.model.toLowerCase().includes(model.toLowerCase())) continue;
    const price = Math.round(v.baseMmr * (1.16 + (h32(vin) % 15) / 100));
    if (priceMax && price > priceMax) continue;
    if (priceMin && price < priceMin) continue;
    results.push({
      stockNumber: "H" + (10000 + (h32(vin) % 9000)),
      vin: v.vin, year: v.year, make: v.make, model: v.model, trim: v.trim,
      color: v.color, mileage: v.mileage, fuel: v.fuel, bodyStyle: v.bodyStyle,
      price, vdpUrl: "https://heritagemotors.com/vdp/" + v.vin.slice(-8),
    });
  }
  res.json({ results, totalCount: results.length });
});

// =============================================================
//  Honda (OEM offers)
// =============================================================

app.get("/honda/finance-offers", (_req, res) => {
  res.json({ offers: HONDA_FINANCE_OFFERS, fetchedAt: nowIso() });
});

// =============================================================
//  Sales calendar
// =============================================================

app.post("/salescal/slots/search", (req, res) => {
  const { preferredWindow } = req.body || {};
  const startDate = new Date();
  const slots = [];
  for (let d = 1; d <= 3; d++) {
    const date = new Date(startDate.getTime() + d * 86400000);
    const day = date.toISOString().slice(0, 10);
    const hours = preferredWindow === "morning" ? [10, 11] : preferredWindow === "afternoon" ? [13, 15, 17] : [11, 14, 17];
    for (const hr of hours) {
      slots.push({ slotId: newId("SAL"), date: day, time: String(hr).padStart(2, "0") + ":00", durationMinutes: 60 });
    }
  }
  res.json({ slots: slots.slice(0, 6) });
});

app.post("/salescal/appointments", (req, res) => {
  const { customerId, customerName, customerPhone, slotId, vehiclesOfInterest, salesRepId } = req.body || {};
  const apptId = newId("SAL");
  const appt = {
    apptId, customerId: customerId || null, customerName: customerName || null, customerPhone: customerPhone || null,
    slotId: slotId || null, vehiclesOfInterest: vehiclesOfInterest || [],
    salesRepId: salesRepId || SALES_REPS[0].id,
    type: "test-drive", status: "confirmed", createdAt: nowIso(),
    locationAddress: "2895 Cobb Pkwy, Marietta, GA 30062",
  };
  STORE.salesAppts.set(apptId, appt);
  res.json(appt);
});

// =============================================================
//  Sales routing
// =============================================================

app.post("/routing/sales-rep", (req, res) => {
  const { wantsProfile, leadId, languagePreference, hotLead } = req.body || {};
  const active = SALES_REPS.filter(r => r.active);
  let pool = active;
  if (languagePreference) pool = pool.filter(r => r.language.includes(languagePreference)) ;
  if (wantsProfile?.fuel === "Electric") pool = pool.filter(r => r.specialties.includes("ev"));
  if (hotLead) pool = pool.filter(r => r.senior);
  if (pool.length === 0) pool = active;
  const seed = (leadId || "") + (wantsProfile?.bodyStyle || "");
  const rep = pool[h32(seed) % pool.length];
  res.json({ assignedRep: rep, rationale: hotLead ? "hot lead → senior" : "round-robin within filter pool" });
});

// =============================================================
//  BDC
// =============================================================

app.post("/bdc/tasks/cross-sell", (req, res) => {
  const { leadId, customerName, vehicleOfInterest, dueAt, priority } = req.body || {};
  const task = {
    taskId: newId("TSK"), leadId: leadId || null, customerName: customerName || null,
    vehicleOfInterest: vehicleOfInterest || null, dueAt: dueAt || new Date(Date.now() + 3 * 86400000).toISOString(),
    priority: priority || "normal", status: "open", createdAt: nowIso(),
  };
  STORE.tasks.push(task);
  res.json(task);
});

// =============================================================
//  Twilio (SMS)
// =============================================================

app.post("/twilio/sms", (req, res) => {
  const { to, body, mediaUrls } = req.body || {};
  if (!to || !body) return res.status(400).json({ error: "to and body required" });
  const messageSid = "SM" + crypto.randomBytes(16).toString("hex");
  STORE.smsLog.push({ messageSid, to, body, mediaUrls: mediaUrls || [], ts: nowIso() });
  res.json({ messageSid, to, status: "queued", numSegments: Math.ceil(body.length / 160), ts: nowIso() });
});

// =============================================================
//  Slack (DM + channel)
// =============================================================

app.post("/slack/dm", (req, res) => {
  const { recipientHandle, message, leadId } = req.body || {};
  const id = newId("DM");
  STORE.slackLog.push({ id, type: "dm", recipientHandle: recipientHandle || null, message: message || "", leadId: leadId || null, ts: nowIso() });
  res.json({ ok: true, id, deliveredAt: nowIso() });
});

// =============================================================
//  Inspection endpoints (for demo / smoke test only)
// =============================================================

app.get("/_state/leads",            (_req, res) => res.json(Array.from(STORE.leads.values())));
app.get("/_state/service-appts",    (_req, res) => res.json(Array.from(STORE.serviceAppts.values())));
app.get("/_state/sales-appts",      (_req, res) => res.json(Array.from(STORE.salesAppts.values())));
app.get("/_state/appraisals",       (_req, res) => res.json(Array.from(STORE.appraisals.values())));
app.get("/_state/tasks",            (_req, res) => res.json(STORE.tasks));
app.get("/_state/sms",              (_req, res) => res.json(STORE.smsLog));
app.get("/_state/slack",            (_req, res) => res.json(STORE.slackLog));
app.get("/_state/notifications",    (_req, res) => res.json(STORE.notifications));

// =============================================================
//  404 + boot
// =============================================================

app.use((req, res) => {
  res.status(404).json({ error: "not found", method: req.method, path: req.path });
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`vAuto Acquire backend listening on :${PORT}`);
});
