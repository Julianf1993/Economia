const { test, before, after, beforeEach } = require("node:test");

// Sin emulador (p. ej. `node --test` a secas) estos tests se saltan en vez
// de fallar por dependencia/emulador ausentes. La forma de correrlos es
// `npm run test:firestore`, que levanta el emulador y define
// FIRESTORE_EMULATOR_HOST.
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  test("reglas Firestore (requiere emulador: npm run test:firestore)", { skip: true }, () => {});
  return;
}

const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_123";
const BOB_UID = "bob_456";

const [emulatorHost, emulatorPortStr] = (
  process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085"
).split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function validSalary() {
  return {
    etiquetaAdicional: "Adicional",
    conceptoAdicional: 573.0,
    montoFijo: 1876.53,
    diasNocturnidad: 21,
    valorNocturnidad: 21.15,
    diasFestivos: 5,
    valorFestivos: 21.82,
    incentivos: 367.0,
    pctIrpf: 18.0,
    etiquetaNovia: "Sueldo de Lis",
    sueldoNovia: 0.0,
  };
}

function validEarnings() {
  return [
    { name: "Adicional", type: "fixed", amount: 573.0, quantity: 0, rate: 0.0 },
    { name: "Monto fijo", type: "fixed", amount: 1876.53, quantity: 0, rate: 0.0 },
    { name: "Nocturnidad", type: "quantity_rate", amount: 0.0, quantity: 21, rate: 21.15 },
    { name: "Festivos", type: "quantity_rate", amount: 0.0, quantity: 5, rate: 21.82 },
    { name: "Incentivos", type: "fixed", amount: 367.0, quantity: 0, rate: 0.0 },
  ];
}

function validDeductions() {
  return [
    { name: "IRPF", type: "percentage", value: 18.0 },
    { name: "Contingencias comunes", type: "percentage", value: 4.85 },
    { name: "Desempleo", type: "percentage", value: 1.55 },
    { name: "Formación profesional", type: "percentage", value: 0.1 },
    { name: "Cuota socios", type: "fixed", value: 135.28 },
  ];
}

function validConfigPayload(uid, timestamp = new Date(Date.now() - 5000)) {
  return {
    userId: uid,
    incomeMode: "conjunto",
    salary: validSalary(),
    earnings: validEarnings(),
    deductions: validDeductions(),
    months: ["Enero", "Febrero", "Marzo", "Abril", "Mayo"],
    categories: [
      { name: "Servicios", values: [420, 360, 420, 360, 420] },
      { name: "Alquiler", values: [1090, 1090, 1090, 1090, 1090] },
    ],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated user: cannot read, list, or write financeConfigs", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).collection("financeConfigs").get()
  );
  await assertFails(
    unauthDb
      .collection("users")
      .doc(ALICE_UID)
      .collection("financeConfigs")
      .doc("current")
      .set(validConfigPayload(ALICE_UID))
  );
});

test("Authenticated owner: create, list, get, and partial update with custom earnings and deductions succeed", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const currentRef = aliceDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("financeConfigs")
    .doc("current");

  await assertSucceeds(currentRef.set(validConfigPayload(ALICE_UID, created)));
  await assertSucceeds(currentRef.get());
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("financeConfigs").get()
  );

  // Partial update adding/removing/editing earnings and deductions
  await assertSucceeds(
    currentRef.update({
      incomeMode: "solo",
      salary: { ...validSalary(), pctIrpf: 19.5 },
      earnings: [
        { name: "Salario base", type: "fixed", amount: 2100.0, quantity: 0, rate: 0.0 },
        { name: "Horas extra", type: "quantity_rate", amount: 0.0, quantity: 8, rate: 25.0 },
      ],
      deductions: [
        { name: "IRPF", type: "percentage", value: 19.5 },
        { name: "Seguro médico", type: "fixed", value: 45.0 },
      ],
      months: ["Enero", "Febrero", "Marzo"],
      categories: [{ name: "Alquiler", values: [1100, 1100, 1100] }],
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Empty earnings and deductions lists also permitted
  await assertSucceeds(
    currentRef.update({
      earnings: [],
      deductions: [],
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Security bounds: reject invalid earning/deduction fields, ghost fields, immutable mutation, and invalid bounds", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const colRef = aliceDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("financeConfigs");

  // Invalid earning type
  const badEarnType = validConfigPayload(ALICE_UID, created);
  badEarnType.earnings = [{ name: "Bonus", type: "hourly", amount: 100, quantity: 0, rate: 0 }];
  await assertFails(colRef.doc("current").set(badEarnType));

  // Negative earning quantity rejected
  const badEarnQty = validConfigPayload(ALICE_UID, created);
  badEarnQty.earnings = [{ name: "Guardias", type: "quantity_rate", amount: 0, quantity: -2, rate: 30 }];
  await assertFails(colRef.doc("current").set(badEarnQty));

  // Ghost field in earning rejected
  const ghostEarn = validConfigPayload(ALICE_UID, created);
  ghostEarn.earnings = [{ name: "Plus", type: "fixed", amount: 50, quantity: 0, rate: 0, extra: 1 }];
  await assertFails(colRef.doc("current").set(ghostEarn));

  // Invalid deduction type
  const badDedType = validConfigPayload(ALICE_UID, created);
  badDedType.deductions = [{ name: "Bad", type: "unknown", value: 10 }];
  await assertFails(colRef.doc("current").set(badDedType));

  // Percentage deduction > 100 rejected
  const badDedPct = validConfigPayload(ALICE_UID, created);
  badDedPct.deductions = [{ name: "IRPF", type: "percentage", value: 120 }];
  await assertFails(colRef.doc("current").set(badDedPct));

  // Ghost field in deduction rejected
  const ghostDed = validConfigPayload(ALICE_UID, created);
  ghostDed.deductions = [{ name: "IRPF", type: "percentage", value: 18, extra: true }];
  await assertFails(colRef.doc("current").set(ghostDed));

  // Valid create, then try immutable createdAt mutation
  await assertSucceeds(colRef.doc("current").set(validConfigPayload(ALICE_UID, created)));
  await assertFails(
    colRef.doc("current").update({
      createdAt: new Date(Date.now() - 500),
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Cross-user isolation: Bob cannot read, list, update, or delete Alice's financeConfigs", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context
      .firestore()
      .collection("users")
      .doc(ALICE_UID)
      .collection("financeConfigs")
      .doc("current")
      .set(validConfigPayload(ALICE_UID));
  });

  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const aliceCol = bobDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("financeConfigs");

  await assertFails(aliceCol.get());
  await assertFails(aliceCol.doc("current").get());
  await assertFails(
    aliceCol.doc("current").update({
      incomeMode: "solo",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertFails(aliceCol.doc("current").delete());
});

test("Payslips subcollection: owner create/list/delete allowed, bounds and cross-user isolation enforced", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 5000);

  const validPayslip = {
    userId: ALICE_UID,
    fileName: "nomina_marzo.pdf",
    periodLabel: "Marzo 2026",
    grossSalary: 3369.78,
    irpfRateApplied: 18.0,
    irpfWithheldAmount: 606.56,
    socialSecurityAmount: 219.03,
    netSalary: 2408.91,
    payPeriodsPerYear: 12,
    notes: "Pagas prorrateadas",
    createdAt: now,
  };

  const alicePayslips = aliceDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("payslips");

  await assertSucceeds(alicePayslips.doc("p_1").set(validPayslip));
  await assertSucceeds(alicePayslips.get());

  // Reject ghost field
  await assertFails(
    alicePayslips.doc("p_ghost").set({ ...validPayslip, extra: "nope" })
  );

  // Reject IRPF rate > 100
  await assertFails(
    alicePayslips.doc("p_bad_rate").set({ ...validPayslip, irpfRateApplied: 110.0 })
  );

  // Cross-user isolation
  const bobPayslips = bobDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("payslips");
  await assertFails(bobPayslips.get());
  await assertFails(bobPayslips.doc("p_1").delete());

  // Owner delete succeeds
  await assertSucceeds(alicePayslips.doc("p_1").delete());
});

test("Household shared space: two members with active householdCode share financeConfigs and payslips; outsiders and exited members are denied", async () => {
  const CHARLIE_UID = "charlie_789";
  const HOUSEHOLD_CODE = "HOGAR-9K2M";
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext(CHARLIE_UID).firestore();
  const now = new Date(Date.now() - 5000);

  // Alice sets her householdCode in users/{uid}/profile/settings
  const aliceSettingsRef = aliceDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings");
  await assertSucceeds(
    aliceSettingsRef.set({
      userId: ALICE_UID,
      householdCode: HOUSEHOLD_CODE,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Bob cannot read or write Alice's profile settings
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings").get());

  // Invalid short householdCode rejected
  await assertFails(
    bobDb.collection("users").doc(BOB_UID).collection("profile").doc("settings").set({
      userId: BOB_UID,
      householdCode: "AB",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Alice creates shared household financeConfigs/current and a shared payslip
  const aliceSharedCfg = aliceDb.collection("households").doc(HOUSEHOLD_CODE).collection("financeConfigs").doc("current");
  await assertSucceeds(aliceSharedCfg.set(validConfigPayload(ALICE_UID, now)));

  const validPayslip = {
    userId: ALICE_UID,
    fileName: "nomina_compartida.pdf",
    periodLabel: "Abril 2026",
    grossSalary: 3200.0,
    irpfRateApplied: 18.0,
    irpfWithheldAmount: 576.0,
    socialSecurityAmount: 210.0,
    netSalary: 2414.0,
    payPeriodsPerYear: 12,
    notes: "Compartida",
    createdAt: now,
  };
  await assertSucceeds(
    aliceDb.collection("households").doc(HOUSEHOLD_CODE).collection("payslips").doc("hp_1").set(validPayslip)
  );

  // Charlie (without householdCode) is blocked from reading, listing, or writing household data
  await assertFails(charlieDb.collection("households").doc(HOUSEHOLD_CODE).collection("financeConfigs").doc("current").get());
  await assertFails(charlieDb.collection("households").doc(HOUSEHOLD_CODE).collection("payslips").get());

  // Bob activates the same householdCode
  const bobSettingsRef = bobDb.collection("users").doc(BOB_UID).collection("profile").doc("settings");
  await assertSucceeds(
    bobSettingsRef.set({
      userId: BOB_UID,
      householdCode: HOUSEHOLD_CODE,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Bob can read and update the shared financeConfigs/current and list/add payslips
  const bobSharedCfg = bobDb.collection("households").doc(HOUSEHOLD_CODE).collection("financeConfigs").doc("current");
  await assertSucceeds(bobSharedCfg.get());
  await assertSucceeds(
    bobSharedCfg.update({
      incomeMode: "solo",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertSucceeds(bobDb.collection("households").doc(HOUSEHOLD_CODE).collection("payslips").get());
  await assertSucceeds(
    bobDb.collection("households").doc(HOUSEHOLD_CODE).collection("payslips").doc("hp_2").set({
      ...validPayslip,
      userId: BOB_UID,
      fileName: "nomina_bob.pdf",
    })
  );

  // Bob exits shared space back to individual mode (householdCode: "")
  await assertSucceeds(
    bobSettingsRef.update({
      householdCode: "",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Once exited, Bob immediately loses access to the household
  await assertFails(bobSharedCfg.get());
  await assertFails(bobDb.collection("households").doc(HOUSEHOLD_CODE).collection("payslips").get());
});

test("Profile settings: sharedSections validation, partial updates, and cross-user isolation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 5000);
  const aliceSettingsRef = aliceDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings");

  const validSections = {
    finance: true,
    payslips: false,
    debts: true,
    savings: false,
    loans: false,
  };

  // Valid create with sharedSections
  await assertSucceeds(
    aliceSettingsRef.set({
      userId: ALICE_UID,
      householdCode: "HOGAR-SEL1",
      sharedSections: validSections,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Valid partial update changing only sharedSections + updatedAt
  await assertSucceeds(
    aliceSettingsRef.update({
      sharedSections: {
        ...validSections,
        savings: true,
      },
      updatedAt: new Date(Date.now() - 2000),
    })
  );

  // Reject missing key
  await assertFails(
    aliceSettingsRef.update({
      sharedSections: {
        finance: true,
        payslips: true,
        debts: true,
        savings: true,
      },
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject extra key (e.g. calendar must never be added here)
  await assertFails(
    aliceSettingsRef.update({
      sharedSections: {
        ...validSections,
        calendar: true,
      },
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject non-boolean value
  await assertFails(
    aliceSettingsRef.update({
      sharedSections: {
        ...validSections,
        finance: "yes",
      },
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject cross-user read or update of settings with sharedSections
  const bobReadingAlice = bobDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings");
  await assertFails(bobReadingAlice.get());
  await assertFails(
    bobReadingAlice.update({
      sharedSections: validSections,
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Debts subcollection: owner CRUD, validation bounds, and cross-user isolation enforced", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 10000);

  const validDebt = {
    userId: ALICE_UID,
    name: "Préstamo coche",
    remainingAmount: 4500.0,
    originalAmount: 6000.0,
    reductionAmount: 250.0,
    frequency: "monthly",
    payDay: 5,
    lastAppliedMonth: "2026-12",
    notes: "Banco principal",
    createdAt: created,
    updatedAt: created,
  };

  const aliceDebts = aliceDb.collection("users").doc(ALICE_UID).collection("debts");

  await assertSucceeds(aliceDebts.doc("d_1").set(validDebt));
  await assertSucceeds(aliceDebts.get());
  await assertSucceeds(
    aliceDebts.doc("d_1").update({
      remainingAmount: 4250.0,
      lastAppliedMonth: "2027-01",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject ghost field
  await assertFails(aliceDebts.doc("d_ghost").set({ ...validDebt, extra: true }));

  // Reject negative balance
  await assertFails(aliceDebts.doc("d_neg").set({ ...validDebt, remainingAmount: -10 }));

  // Reject invalid frequency
  await assertFails(aliceDebts.doc("d_freq").set({ ...validDebt, frequency: "weekly" }));

  // Reject invalid payDay > 28
  await assertFails(aliceDebts.doc("d_day").set({ ...validDebt, payDay: 31 }));

  // Reject invalid lastAppliedMonth format
  await assertFails(aliceDebts.doc("d_month").set({ ...validDebt, lastAppliedMonth: "2026/12" }));

  // Reject immutable createdAt mutation
  await assertFails(
    aliceDebts.doc("d_1").update({
      createdAt: new Date(Date.now() - 500),
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Cross-user isolation
  const bobDebts = bobDb.collection("users").doc(ALICE_UID).collection("debts");
  await assertFails(bobDebts.get());
  await assertFails(bobDebts.doc("d_1").delete());

  // Owner delete succeeds
  await assertSucceeds(aliceDebts.doc("d_1").delete());
});

test("Household debts: members share CRUD while outsiders and exited members are denied", async () => {
  const CHARLIE_UID = "charlie_789";
  const HOUSEHOLD_CODE = "DEUDAS-42A";
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext(CHARLIE_UID).firestore();
  const now = new Date(Date.now() - 5000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings").set({
      userId: ALICE_UID,
      householdCode: HOUSEHOLD_CODE,
      createdAt: now,
      updatedAt: now,
    })
  );
  const bobSettingsRef = bobDb.collection("users").doc(BOB_UID).collection("profile").doc("settings");
  await assertSucceeds(
    bobSettingsRef.set({
      userId: BOB_UID,
      householdCode: HOUSEHOLD_CODE,
      createdAt: now,
      updatedAt: now,
    })
  );

  const sharedDebt = {
    userId: ALICE_UID,
    name: "Tarjeta conjunta",
    remainingAmount: 800.0,
    originalAmount: 1200.0,
    reductionAmount: 100.0,
    frequency: "manual",
    payDay: 1,
    lastAppliedMonth: "",
    notes: "Sin intereses",
    createdAt: now,
    updatedAt: now,
  };

  const aliceSharedDebts = aliceDb.collection("households").doc(HOUSEHOLD_CODE).collection("debts");
  await assertSucceeds(aliceSharedDebts.doc("hd_1").set(sharedDebt));

  // Bob can read and reduce the shared debt created by Alice
  const bobSharedDebts = bobDb.collection("households").doc(HOUSEHOLD_CODE).collection("debts");
  await assertSucceeds(bobSharedDebts.get());
  await assertSucceeds(
    bobSharedDebts.doc("hd_1").update({
      remainingAmount: 700.0,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Bob cannot spoof Alice's userId when creating a new household debt
  await assertFails(
    bobSharedDebts.doc("hd_spoof").set({ ...sharedDebt, userId: ALICE_UID })
  );

  // Charlie (outsider) cannot read or write household debts
  const charlieSharedDebts = charlieDb.collection("households").doc(HOUSEHOLD_CODE).collection("debts");
  await assertFails(charlieSharedDebts.get());
  await assertFails(charlieSharedDebts.doc("hd_1").delete());

  // Bob exits household and loses access
  await assertSucceeds(
    bobSettingsRef.update({
      householdCode: "",
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertFails(bobSharedDebts.get());
});

test("Debts subDebts: nested concepts allowed with strict validation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const aliceDebts = aliceDb.collection("users").doc(ALICE_UID).collection("debts");

  const validSub = {
    id: "sub_1",
    name: "Móvil financiado",
    remainingAmount: 300.0,
    originalAmount: 600.0,
    reductionAmount: 50.0,
    frequency: "monthly",
    payDay: 5,
    lastAppliedMonth: "2026-12",
    notes: "Sin intereses",
  };

  const parentWithSubs = {
    userId: ALICE_UID,
    name: "Tarjeta principal",
    remainingAmount: 500.0,
    originalAmount: 1000.0,
    reductionAmount: 100.0,
    frequency: "monthly",
    payDay: 5,
    lastAppliedMonth: "",
    notes: "Agrupada",
    subDebts: [validSub],
    createdAt: created,
    updatedAt: created,
  };

  await assertSucceeds(aliceDebts.doc("d_parent").set(parentWithSubs));

  // Update subDebts with empty list allowed
  await assertSucceeds(
    aliceDebts.doc("d_parent").update({
      subDebts: [],
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject ghost field inside subDebt
  await assertFails(
    aliceDebts.doc("d_bad_sub").set({
      ...parentWithSubs,
      subDebts: [{ ...validSub, extra: true }],
    })
  );

  // Reject negative amount inside subDebt
  await assertFails(
    aliceDebts.doc("d_neg_sub").set({
      ...parentWithSubs,
      subDebts: [{ ...validSub, remainingAmount: -5 }],
    })
  );

  // Reject invalid payDay inside subDebt
  await assertFails(
    aliceDebts.doc("d_day_sub").set({
      ...parentWithSubs,
      subDebts: [{ ...validSub, payDay: 30 }],
    })
  );
});

test("Budget categories subItems: nested concepts allowed with strict validation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const currentRef = aliceDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("financeConfigs")
    .doc("current");

  const payload = validConfigPayload(ALICE_UID, created);
  payload.categories = [
    {
      name: "Servicios",
      values: [145, 145, 145, 145, 145],
      subItems: [
        { name: "Netflix", values: [15, 15, 15, 15, 15] },
        { name: "Gimnasio", values: [40, 40, 40, 40, 40] },
        { name: "Luz", values: [55, 55, 55, 55, 55] },
        { name: "Gas", values: [35, 35, 35, 35, 35] },
      ],
    },
    { name: "Alquiler", values: [1090, 1090, 1090, 1090, 1090] },
  ];
  await assertSucceeds(currentRef.set(payload));

  // Empty subItems list allowed
  await assertSucceeds(
    currentRef.update({
      categories: [{ name: "Servicios", values: [100, 100, 100, 100, 100], subItems: [] }],
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject ghost field inside subItems
  await assertFails(
    currentRef.update({
      categories: [
        {
          name: "Servicios",
          values: [10, 10, 10, 10, 10],
          subItems: [{ name: "Netflix", values: [10, 10, 10, 10, 10], extra: true }],
        },
      ],
      updatedAt: new Date(Date.now() - 900),
    })
  );

  // Reject oversized name inside subItems
  await assertFails(
    currentRef.update({
      categories: [
        {
          name: "Servicios",
          values: [10, 10, 10, 10, 10],
          subItems: [{ name: "x".repeat(61), values: [10, 10, 10, 10, 10] }],
        },
      ],
      updatedAt: new Date(Date.now() - 800),
    })
  );

  // Reject oversized subItems list (> 40)
  const tooMany = Array.from({ length: 41 }, (_, i) => ({
    name: `Item ${i}`,
    values: [1, 1, 1, 1, 1],
  }));
  await assertFails(
    currentRef.update({
      categories: [
        { name: "Servicios", values: [41, 41, 41, 41, 41], subItems: tooMany },
      ],
      updatedAt: new Date(Date.now() - 700),
    })
  );
});

test("Household heavy payload: update with partnerSalaries, earnings, deductions, 24 months, and 8+ category subItems stays well under expression limits", async () => {
  const HOUSEHOLD_CODE = "HOGAR-HEAVY1";
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 20000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings").set({
      userId: ALICE_UID,
      householdCode: HOUSEHOLD_CODE,
      createdAt: created,
      updatedAt: created,
    })
  );
  await assertSucceeds(
    bobDb.collection("users").doc(BOB_UID).collection("profile").doc("settings").set({
      userId: BOB_UID,
      householdCode: HOUSEHOLD_CODE,
      createdAt: created,
      updatedAt: created,
    })
  );

  const months24 = Array.from({ length: 24 }, (_, i) => `Mes ${i + 1}`);
  const subItems12 = Array.from({ length: 12 }, (_, i) => ({
    name: `Subitem ${i + 1}`,
    values: months24.map(() => 36.42),
  }));

  const heavyPayload = {
    ...validConfigPayload(ALICE_UID, created),
    partnerSalaries: [
      { name: "Sueldo de Lis", amount: 1450.5 },
      { name: "Extra pareja", amount: 200.0 },
    ],
    months: months24,
    categories: [
      { name: "Servicios", values: months24.map(() => 437.0), subItems: subItems12 },
      { name: "Alquiler", values: months24.map(() => 1080.0) },
      { name: "Comida", values: months24.map(() => 350.0) },
      { name: "Ahorro", values: months24.map(() => 162.0) },
    ],
  };

  const aliceSharedCfg = aliceDb
    .collection("households")
    .doc(HOUSEHOLD_CODE)
    .collection("financeConfigs")
    .doc("current");

  await assertSucceeds(aliceSharedCfg.set(heavyPayload));

  // Update from second household member with updated subItems & partnerSalaries
  const bobSharedCfg = bobDb
    .collection("households")
    .doc(HOUSEHOLD_CODE)
    .collection("financeConfigs")
    .doc("current");

  await assertSucceeds(
    bobSharedCfg.update({
      incomeMode: "conjunto",
      salary: { ...validSalary(), pctIrpf: 19.0 },
      earnings: validEarnings(),
      deductions: validDeductions(),
      partnerSalaries: [{ name: "Sueldo de Lis", amount: 1520.0 }],
      months: months24,
      categories: heavyPayload.categories,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Household debt with subDebts and household loanSimulation with offerB also succeed
  const sharedDebtRef = aliceDb.collection("households").doc(HOUSEHOLD_CODE).collection("debts").doc("hd_heavy");
  await assertSucceeds(
    sharedDebtRef.set({
      userId: ALICE_UID,
      name: "Préstamo reforma",
      remainingAmount: 3200,
      originalAmount: 5000,
      reductionAmount: 200,
      frequency: "monthly",
      payDay: 5,
      lastAppliedMonth: "2026-12",
      notes: "Con subdeudas",
      subDebts: [
        {
          id: "sub_h1",
          name: "Ventanas",
          remainingAmount: 1200,
          originalAmount: 2000,
          reductionAmount: 100,
          frequency: "monthly",
          payDay: 5,
          lastAppliedMonth: "2026-12",
          notes: "Cuota fija",
        },
      ],
      createdAt: created,
      updatedAt: created,
    })
  );

  const sharedLoanRef = bobDb.collection("households").doc(HOUSEHOLD_CODE).collection("loanSimulations").doc("hl_heavy");
  await assertSucceeds(
    sharedLoanRef.set({
      userId: BOB_UID,
      name: "Hipoteca comparada",
      offerA: { amount: 150000, termMonths: 360, tinPct: 2.8, feeType: "pct", feeValue: 0.5 },
      offerB: { amount: 150000, termMonths: 300, tinPct: 2.5, feeType: "eur", feeValue: 600 },
      isComparing: true,
      createdAt: created,
      updatedAt: created,
    })
  );
});

test("Earnings subItems and calculation formulas: allowed with strict validation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const currentRef = aliceDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("financeConfigs")
    .doc("current");

  const payload = validConfigPayload(ALICE_UID, created);
  payload.earnings = [
    {
      id: "earn_1",
      name: "Monto fijo",
      type: "fixed",
      amount: 1680.0,
      quantity: 0,
      rate: 0,
      subItems: [
        {
          id: "esub_base",
          name: "Salario base",
          calcMode: "fixed",
          amount: 1200.0,
          quantity: 0,
          rate: 0,
          refId: "",
          refOp: "mul",
          refVal: 0,
          formula: "",
        },
        {
          id: "esub_ant",
          name: "Antigüedad",
          calcMode: "ref_op",
          amount: 180.0,
          quantity: 0,
          rate: 0,
          refId: "esub_base",
          refOp: "mul",
          refVal: 0.15,
          formula: "",
        },
        {
          id: "esub_form",
          name: "Complemento",
          calcMode: "formula",
          amount: 300.0,
          quantity: 0,
          rate: 0,
          refId: "",
          refOp: "mul",
          refVal: 0,
          formula: "[Salario base] * 0.25",
        },
      ],
    },
    {
      id: "earn_calc",
      name: "Plus objetivo",
      type: "fixed",
      amount: 168.0,
      quantity: 0,
      rate: 0,
      calcMode: "ref_op",
      refId: "earn_1",
      refOp: "pct",
      refVal: 10,
    },
  ];

  await assertSucceeds(currentRef.set(payload));

  // Partial update modifying earnings subItems and formulas also succeeds
  await assertSucceeds(
    currentRef.update({
      earnings: payload.earnings,
      updatedAt: new Date(Date.now() - 900),
    })
  );

  // Reject ghost field inside earning subItem
  await assertFails(
    currentRef.update({
      earnings: [
        {
          id: "earn_1",
          name: "Monto fijo",
          type: "fixed",
          amount: 100,
          quantity: 0,
          rate: 0,
          subItems: [
            {
              id: "esub_1",
              name: "Base",
              calcMode: "fixed",
              amount: 100,
              quantity: 0,
              rate: 0,
              refId: "",
              refOp: "mul",
              refVal: 0,
              formula: "",
              ghostField: true,
            },
          ],
        },
      ],
      updatedAt: new Date(Date.now() - 800),
    })
  );

  // Reject invalid calcMode inside earning subItem
  await assertFails(
    currentRef.update({
      earnings: [
        {
          id: "earn_1",
          name: "Monto fijo",
          type: "fixed",
          amount: 100,
          quantity: 0,
          rate: 0,
          subItems: [
            {
              id: "esub_1",
              name: "Base",
              calcMode: "eval_js",
              amount: 100,
              quantity: 0,
              rate: 0,
              refId: "",
              refOp: "mul",
              refVal: 0,
              formula: "",
            },
          ],
        },
      ],
      updatedAt: new Date(Date.now() - 700),
    })
  );
});

test("Baremo general and per-item/sub-item baremo: allowed with strict validation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const created = new Date(Date.now() - 10000);
  const currentRef = aliceDb
    .collection("users")
    .doc(ALICE_UID)
    .collection("financeConfigs")
    .doc("current");

  const payload = validConfigPayload(ALICE_UID, created);
  payload.baremoGeneral = 1.25;
  payload.earnings = [
    {
      id: "earn_1",
      name: "Monto fijo",
      type: "fixed",
      amount: 1680.0,
      quantity: 0,
      rate: 0,
      baremo: 1.1,
      baremoMode: "ref",
      subItems: [
        {
          id: "esub_base",
          name: "Salario base",
          calcMode: "fixed",
          amount: 1200.0,
          quantity: 0,
          rate: 0,
          refId: "",
          refOp: "mul",
          refVal: 0,
          formula: "",
          baremo: 1.25,
          baremoMode: "mul",
        },
        {
          id: "esub_form",
          name: "Plus baremo",
          calcMode: "formula",
          amount: 250.0,
          quantity: 0,
          rate: 0,
          refId: "",
          refOp: "mul",
          refVal: 0,
          formula: "200 * [Baremo general]",
          baremo: 1.15,
          baremoMode: "ref",
        },
      ],
    },
    {
      id: "earn_bar",
      name: "Complemento",
      type: "fixed",
      amount: 125.0,
      quantity: 0,
      rate: 0,
      calcMode: "ref_op",
      refId: "__baremo_general__",
      refOp: "mul",
      refVal: 100,
      baremo: 1.5,
      baremoMode: "mul",
    },
  ];

  await assertSucceeds(currentRef.set(payload));

  // Partial update resetting baremoGeneral to 0 and updating baremo items succeeds
  await assertSucceeds(
    currentRef.update({
      baremoGeneral: 0,
      earnings: payload.earnings,
      updatedAt: new Date(Date.now() - 900),
    })
  );

  // Reject negative baremoGeneral
  await assertFails(
    currentRef.update({
      baremoGeneral: -0.5,
      updatedAt: new Date(Date.now() - 800),
    })
  );

  // Reject invalid baremoMode on EarningItem
  await assertFails(
    currentRef.update({
      earnings: [
        {
          id: "earn_bad",
          name: "Plus",
          type: "fixed",
          amount: 100,
          quantity: 0,
          rate: 0,
          baremo: 1.2,
          baremoMode: "divide",
        },
      ],
      updatedAt: new Date(Date.now() - 750),
    })
  );

  // Reject baremoMode without baremo on EarningSubItem
  await assertFails(
    currentRef.update({
      earnings: [
        {
          id: "earn_1",
          name: "Monto fijo",
          type: "fixed",
          amount: 100,
          quantity: 0,
          rate: 0,
          subItems: [
            {
              id: "esub_1",
              name: "Base",
              calcMode: "fixed",
              amount: 100,
              quantity: 0,
              rate: 0,
              refId: "",
              refOp: "mul",
              refVal: 0,
              formula: "",
              baremoMode: "mul",
            },
          ],
        },
      ],
      updatedAt: new Date(Date.now() - 700),
    })
  );

  // Also verify household financeConfigs create + update with baremoGeneral & subItems succeeds
  const HH_CODE = "HOGAR-BAR1";
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings").set({
      userId: ALICE_UID,
      householdCode: HH_CODE,
      createdAt: created,
      updatedAt: created,
    })
  );
  const hhCfgRef = aliceDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current");
  await assertSucceeds(hhCfgRef.set(payload));
  await assertSucceeds(
    hhCfgRef.update({
      baremoGeneral: 1.5,
      earnings: payload.earnings,
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Savings goals: owner and household CRUD allowed with strict validation and isolation", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const created = new Date(Date.now() - 8000);

  const validGoal = (uid) => ({
    userId: uid,
    name: "Fondo de emergencia",
    category: "emergencia",
    icon: "🛡️",
    currentAmount: 2500,
    targetAmount: 6000,
    monthlyContribution: 300,
    priority: "high",
    targetDate: "2027-06",
    notes: "Colchón de 6 meses",
    createdAt: created,
    updatedAt: created,
  });

  const aliceGoalRef = aliceDb.collection("users").doc(ALICE_UID).collection("savingsGoals").doc("sav_1");
  await assertSucceeds(aliceGoalRef.set(validGoal(ALICE_UID)));
  await assertSucceeds(aliceGoalRef.get());

  // Cross-user read/write blocked
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("savingsGoals").doc("sav_1").get()
  );
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("savingsGoals").doc("sav_2").set(validGoal(BOB_UID))
  );

  // Invalid category or negative amount blocked
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("savingsGoals").doc("sav_bad1").set({
      ...validGoal(ALICE_UID),
      category: "invalid_cat",
    })
  );
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("savingsGoals").doc("sav_bad2").set({
      ...validGoal(ALICE_UID),
      currentAmount: -10,
    })
  );

  // Owner partial update allowed
  await assertSucceeds(
    aliceGoalRef.update({
      currentAmount: 2800,
      updatedAt: new Date(Date.now() - 4000),
    })
  );

  // Household sharing
  const HH_CODE = "HOGAR-SAV1";
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("profile").doc("settings").set({
      userId: ALICE_UID,
      householdCode: HH_CODE,
      createdAt: created,
      updatedAt: created,
    })
  );
  const hhGoalRef = aliceDb.collection("households").doc(HH_CODE).collection("savingsGoals").doc("sav_hh_1");
  await assertSucceeds(hhGoalRef.set(validGoal(ALICE_UID)));

  // Bob cannot access household before joining
  await assertFails(
    bobDb.collection("households").doc(HH_CODE).collection("savingsGoals").doc("sav_hh_1").get()
  );

  // Bob joins household -> can read & update
  await assertSucceeds(
    bobDb.collection("users").doc(BOB_UID).collection("profile").doc("settings").set({
      userId: BOB_UID,
      householdCode: HH_CODE,
      createdAt: created,
      updatedAt: created,
    })
  );
  await assertSucceeds(
    bobDb.collection("households").doc(HH_CODE).collection("savingsGoals").doc("sav_hh_1").get()
  );
  await assertSucceeds(
    bobDb.collection("households").doc(HH_CODE).collection("savingsGoals").doc("sav_hh_1").update({
      currentAmount: 3100,
      updatedAt: new Date(Date.now() - 2000),
    })
  );

  // Delete allowed by member/owner
  await assertSucceeds(aliceGoalRef.delete());
  await assertSucceeds(hhGoalRef.delete());
});

// =========================================================
// SHARING, SECURE INVITES & MEMBER ACCESS CONTROL TESTS
// =========================================================
const INV_TOKEN_VIEW = "Tok_ViewOnly_1234567890abcdef1234567890ABCD";
const INV_TOKEN_EDIT = "Tok_EditOnly_1234567890abcdef1234567890EFGH";
const INV_TOKEN_REVOKED = "Tok_Revoked__1234567890abcdef1234567890IJKL";
const INV_TOKEN_EXPIRED = "Tok_Expired__1234567890abcdef1234567890MNOP";

function makeMemberDoc(uid, role, sections, inviteToken, now, status = "active") {
  return {
    userId: uid,
    displayName: uid,
    email: `${uid}@example.com`,
    role,
    sections,
    inviteToken,
    status,
    joinedAt: now,
    updatedAt: now,
  };
}

function makeInviteDoc(ownerUid, householdId, role, sections, now, overrides = {}) {
  return {
    householdId,
    ownerUid,
    ownerLabel: "Alice",
    role,
    sections,
    singleUse: true,
    maxUses: 1,
    usedCount: 0,
    status: "active",
    lastAcceptedBy: "",
    expiresAt: new Date(now.getTime() + 48 * 3600 * 1000),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test("Protected household invites: expired, revoked, used, and unauthenticated attempts are blocked; outsiders cannot guess householdCode or list invites", async () => {
  const HH_CODE = "HOGAR-PROT1";
  const CHARLIE_UID = "charlie_789";
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext(CHARLIE_UID).firestore();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const now = new Date(Date.now() - 5000);
  const allSections = { finance: true, payslips: true, debts: true, savings: true, loans: true };
  const viewSections = { finance: true, payslips: false, debts: false, savings: true, loans: false };

  // Alice creates protected household meta + owner member atomically
  const initBatch = aliceDb.batch();
  initBatch.set(aliceDb.collection("households").doc(HH_CODE).collection("meta").doc("config"), {
    ownerUid: ALICE_UID,
    ownerLabel: "Alice",
    createdAt: now,
    updatedAt: now,
  });
  initBatch.set(
    aliceDb.collection("households").doc(HH_CODE).collection("members").doc(ALICE_UID),
    makeMemberDoc(ALICE_UID, "owner", allSections, "", now)
  );
  await assertSucceeds(initBatch.commit());

  // Alice creates finance config and private payslip inside protected household
  await assertSucceeds(
    aliceDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current").set(validConfigPayload(ALICE_UID, now))
  );

  // Outsider Charlie sets householdCode in his OWN profile/settings trying to bypass invite -> STILL DENIED!
  await assertSucceeds(
    charlieDb.collection("users").doc(CHARLIE_UID).collection("profile").doc("settings").set({
      userId: CHARLIE_UID,
      householdCode: HH_CODE,
      createdAt: now,
      updatedAt: now,
    })
  );
  await assertFails(
    charlieDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current").get()
  );
  await assertFails(
    charlieDb.collection("households").doc(HH_CODE).collection("meta").doc("config").get()
  );

  // Alice creates valid invite, revoked invite, and pre-seeds expired invite
  await assertSucceeds(
    aliceDb.collection("householdInvites").doc(INV_TOKEN_VIEW).set(
      makeInviteDoc(ALICE_UID, HH_CODE, "viewer", viewSections, now)
    )
  );
  await assertSucceeds(
    aliceDb.collection("householdInvites").doc(INV_TOKEN_REVOKED).set(
      makeInviteDoc(ALICE_UID, HH_CODE, "viewer", viewSections, now)
    )
  );
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection("householdInvites").doc(INV_TOKEN_EXPIRED).set(
      makeInviteDoc(ALICE_UID, HH_CODE, "viewer", viewSections, now, {
        expiresAt: new Date(Date.now() - 60000),
      })
    );
  });

  // Unauthenticated cannot read invite
  await assertFails(unauthDb.collection("householdInvites").doc(INV_TOKEN_VIEW).get());

  // Outsider cannot list invites (only owner can list own invites)
  await assertFails(bobDb.collection("householdInvites").get());
  await assertSucceeds(aliceDb.collection("householdInvites").where("ownerUid", "==", ALICE_UID).get());

  // Non-owner cannot revoke Alice's invite
  await assertFails(
    bobDb.collection("householdInvites").doc(INV_TOKEN_REVOKED).update({
      status: "revoked",
      updatedAt: now,
    })
  );

  // Owner revokes invite
  await assertSucceeds(
    aliceDb.collection("householdInvites").doc(INV_TOKEN_REVOKED).update({
      status: "revoked",
      updatedAt: now,
    })
  );

  // Revoked and expired invites cannot even be read by non-owners
  await assertFails(bobDb.collection("householdInvites").doc(INV_TOKEN_REVOKED).get());
  await assertFails(bobDb.collection("householdInvites").doc(INV_TOKEN_EXPIRED).get());

  // Revoked invite cannot create member
  const badRevokedBatch = bobDb.batch();
  badRevokedBatch.update(bobDb.collection("householdInvites").doc(INV_TOKEN_REVOKED), {
    usedCount: 1,
    status: "used",
    lastAcceptedBy: BOB_UID,
    updatedAt: now,
  });
  badRevokedBatch.set(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID),
    makeMemberDoc(BOB_UID, "viewer", viewSections, INV_TOKEN_REVOKED, now)
  );
  await assertFails(badRevokedBatch.commit());

  // Expired invite cannot create member
  const badExpiredBatch = bobDb.batch();
  badExpiredBatch.update(bobDb.collection("householdInvites").doc(INV_TOKEN_EXPIRED), {
    usedCount: 1,
    status: "used",
    lastAcceptedBy: BOB_UID,
    updatedAt: now,
  });
  badExpiredBatch.set(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID),
    makeMemberDoc(BOB_UID, "viewer", viewSections, INV_TOKEN_EXPIRED, now)
  );
  await assertFails(badExpiredBatch.commit());

  // Redeeming valid invite WITHOUT updating invite doc is blocked
  await assertFails(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID).set(
      makeMemberDoc(BOB_UID, "viewer", viewSections, INV_TOKEN_VIEW, now)
    )
  );

  // Redeeming valid invite WITH privilege escalation (viewer -> editor) is blocked
  const escRoleBatch = bobDb.batch();
  escRoleBatch.update(bobDb.collection("householdInvites").doc(INV_TOKEN_VIEW), {
    usedCount: 1,
    status: "used",
    lastAcceptedBy: BOB_UID,
    updatedAt: now,
  });
  escRoleBatch.set(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID),
    makeMemberDoc(BOB_UID, "editor", viewSections, INV_TOKEN_VIEW, now)
  );
  await assertFails(escRoleBatch.commit());

  // Redeeming valid invite WITH extra section (payslips: true) is blocked
  const escSecBatch = bobDb.batch();
  escSecBatch.update(bobDb.collection("householdInvites").doc(INV_TOKEN_VIEW), {
    usedCount: 1,
    status: "used",
    lastAcceptedBy: BOB_UID,
    updatedAt: now,
  });
  escSecBatch.set(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID),
    makeMemberDoc(BOB_UID, "viewer", allSections, INV_TOKEN_VIEW, now)
  );
  await assertFails(escSecBatch.commit());

  // Valid atomic acceptance by Bob succeeds
  const okBatch = bobDb.batch();
  okBatch.update(bobDb.collection("householdInvites").doc(INV_TOKEN_VIEW), {
    usedCount: 1,
    status: "used",
    lastAcceptedBy: BOB_UID,
    updatedAt: now,
  });
  okBatch.set(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID),
    makeMemberDoc(BOB_UID, "viewer", viewSections, INV_TOKEN_VIEW, now)
  );
  await assertSucceeds(okBatch.commit());

  // Already-used single-use invite cannot be reused by Charlie
  const reuseBatch = charlieDb.batch();
  reuseBatch.update(charlieDb.collection("householdInvites").doc(INV_TOKEN_VIEW), {
    usedCount: 2,
    status: "used",
    lastAcceptedBy: CHARLIE_UID,
    updatedAt: now,
  });
  reuseBatch.set(
    charlieDb.collection("households").doc(HH_CODE).collection("members").doc(CHARLIE_UID),
    makeMemberDoc(CHARLIE_UID, "viewer", viewSections, INV_TOKEN_VIEW, now)
  );
  await assertFails(reuseBatch.commit());
});

test("Invite role & section enforcement + immediate access revocation", async () => {
  const HH_CODE = "HOGAR-ROLE1";
  const CHARLIE_UID = "charlie_789";
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext(CHARLIE_UID).firestore();
  const now = new Date(Date.now() - 5000);

  const allSections = { finance: true, payslips: true, debts: true, savings: true, loans: true };
  const viewerSections = { finance: true, payslips: false, debts: false, savings: true, loans: false };
  const editorSections = { finance: true, payslips: false, debts: true, savings: false, loans: false };

  // Setup protected household & owner docs
  const initBatch = aliceDb.batch();
  initBatch.set(aliceDb.collection("households").doc(HH_CODE).collection("meta").doc("config"), {
    ownerUid: ALICE_UID,
    ownerLabel: "Alice",
    createdAt: now,
    updatedAt: now,
  });
  initBatch.set(
    aliceDb.collection("households").doc(HH_CODE).collection("members").doc(ALICE_UID),
    makeMemberDoc(ALICE_UID, "owner", allSections, "", now)
  );
  await assertSucceeds(initBatch.commit());

  await assertSucceeds(
    aliceDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current").set(validConfigPayload(ALICE_UID, now))
  );
  await assertSucceeds(
    aliceDb.collection("households").doc(HH_CODE).collection("payslips").doc("p_priv").set({
      userId: ALICE_UID,
      fileName: "nomina_alice.pdf",
      periodLabel: "Mayo 2026",
      grossSalary: 3000,
      irpfRateApplied: 18,
      irpfWithheldAmount: 540,
      socialSecurityAmount: 190,
      netSalary: 2270,
      payPeriodsPerYear: 12,
      notes: "Privada",
      createdAt: now,
    })
  );
  await assertSucceeds(
    aliceDb.collection("households").doc(HH_CODE).collection("debts").doc("d_shared").set({
      userId: ALICE_UID,
      name: "Préstamo hogar",
      remainingAmount: 1000,
      originalAmount: 2000,
      reductionAmount: 100,
      frequency: "monthly",
      payDay: 5,
      lastAppliedMonth: "2026-12",
      notes: "",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Create viewer invite for Bob and editor invite for Charlie
  await assertSucceeds(
    aliceDb.collection("householdInvites").doc(INV_TOKEN_VIEW).set(
      makeInviteDoc(ALICE_UID, HH_CODE, "viewer", viewerSections, now)
    )
  );
  await assertSucceeds(
    aliceDb.collection("householdInvites").doc(INV_TOKEN_EDIT).set(
      makeInviteDoc(ALICE_UID, HH_CODE, "editor", editorSections, now)
    )
  );

  // Bob accepts viewer invite
  const bobJoin = bobDb.batch();
  bobJoin.update(bobDb.collection("householdInvites").doc(INV_TOKEN_VIEW), {
    usedCount: 1, status: "used", lastAcceptedBy: BOB_UID, updatedAt: now,
  });
  bobJoin.set(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID),
    makeMemberDoc(BOB_UID, "viewer", viewerSections, INV_TOKEN_VIEW, now)
  );
  await assertSucceeds(bobJoin.commit());

  // Bob (viewer) CAN read financeConfigs/current, CANNOT write it, CANNOT read payslips or debts
  await assertSucceeds(bobDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current").get());
  await assertFails(
    bobDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current").update({
      incomeMode: "solo",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertFails(bobDb.collection("households").doc(HH_CODE).collection("payslips").get());
  await assertFails(bobDb.collection("households").doc(HH_CODE).collection("debts").get());

  // Bob cannot list other members or self-promote to editor
  await assertFails(bobDb.collection("households").doc(HH_CODE).collection("members").get());
  await assertFails(
    bobDb.collection("households").doc(HH_CODE).collection("members").doc(BOB_UID).update({
      role: "editor",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Charlie accepts editor invite (finance + debts only, NO payslips)
  const charlieJoin = charlieDb.batch();
  charlieJoin.update(charlieDb.collection("householdInvites").doc(INV_TOKEN_EDIT), {
    usedCount: 1, status: "used", lastAcceptedBy: CHARLIE_UID, updatedAt: now,
  });
  charlieJoin.set(
    charlieDb.collection("households").doc(HH_CODE).collection("members").doc(CHARLIE_UID),
    makeMemberDoc(CHARLIE_UID, "editor", editorSections, INV_TOKEN_EDIT, now)
  );
  await assertSucceeds(charlieJoin.commit());

  // Charlie CAN read/update finance and debts, CANNOT read payslips
  await assertSucceeds(
    charlieDb.collection("households").doc(HH_CODE).collection("debts").doc("d_shared").update({
      remainingAmount: 900,
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertFails(charlieDb.collection("households").doc(HH_CODE).collection("payslips").get());

  // Alice removes Charlie's access (status = 'revoked')
  await assertSucceeds(
    aliceDb.collection("households").doc(HH_CODE).collection("members").doc(CHARLIE_UID).update({
      status: "revoked",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Charlie is IMMEDIATELY blocked from reading or writing even though he was an editor
  await assertFails(charlieDb.collection("households").doc(HH_CODE).collection("financeConfigs").doc("current").get());
  await assertFails(
    charlieDb.collection("households").doc(HH_CODE).collection("debts").doc("d_shared").update({
      remainingAmount: 500,
      updatedAt: new Date(Date.now() - 100),
    })
  );
});





