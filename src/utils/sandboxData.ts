import {
  ActaConteo,
  AnnualBudget,
  AppUserSession,
  AuditActionType,
  AuditLogEntry,
  AuthorizedUser,
  CashBankReconciliation,
  ChurchConfig,
  ExpenseCategory,
  IncomeCategory,
  Member,
  Obligation,
  PaymentMethod,
  Transaction,
  TransactionType,
  UserRoleId,
} from '../types/treasury';
import { DEFAULT_CHURCH_CONFIG } from './constants';
import {
  ROLE_ID_TO_NAME,
  formatConsecutiveNumber,
  getMaxConsecutiveNumber,
} from './auditAndAuth';

// Bumped to v2 so testers immediately receive the full Jan–Nov multi-month dataset
export const SANDBOX_STORAGE_KEY = 'ekklesia_sandbox_v2_state';
export const SANDBOX_ROLE_STORAGE_KEY = 'ekklesia_sandbox_v1_active_role';

export interface SandboxState {
  config: ChurchConfig;
  transactions: Transaction[];
  actas: ActaConteo[];
  members: Member[];
  obligations: Obligation[];
  budgets: AnnualBudget[];
  reconciliations: CashBankReconciliation[];
  authorizedUsers: AuthorizedUser[];
  auditLogs: AuditLogEntry[];
}

export function createSandboxSession(roleId: UserRoleId = 'tesorero'): AppUserSession {
  const roleName = ROLE_ID_TO_NAME[roleId] || 'Tesorero Principal';
  const isAdmin = roleId === 'tesorero' || roleId === 'pastor';
  return {
    uid: `sandbox-${roleId}`,
    name: `${roleName} (Prueba)`,
    role: roleName,
    roleId,
    email: `${roleId}@modo-prueba.local`,
    isAdmin,
  };
}

/**
 * Deterministic PRNG (Mulberry32) so tests are reproducible while user resets can pick fresh random seeds.
 */
function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function roundToThousand(value: number): number {
  return Math.max(5000, Math.round(value / 1000) * 1000);
}

function getSafeDayDate(year: number, monthIndexZero: number, day: number): string {
  const clampedMonth = Math.max(0, Math.min(11, monthIndexZero));
  const maxDay = new Date(year, clampedMonth + 1, 0).getDate();
  const safeDay = Math.max(1, Math.min(maxDay, day));
  const mm = String(clampedMonth + 1).padStart(2, '0');
  const dd = String(safeDay).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

const FICTIONAL_MEMBERS_POOL: { fullName: string; ministry: string }[] = [
  { fullName: 'Carlos Demo Méndez', ministry: 'Caballeros' },
  { fullName: 'Laura Demo Torres', ministry: 'Damas / Dorcas' },
  { fullName: 'Mateo Demo Rojas', ministry: 'Jóvenes' },
  { fullName: 'Sofía Demo Castillo', ministry: 'Escuela Bíblica' },
  { fullName: 'Andrés Demo Vargas', ministry: 'Alabanza' },
  { fullName: 'Valentina Demo Ríos', ministry: 'Intercesión' },
  { fullName: 'Daniel Demo Paredes', ministry: 'Ujieres' },
  { fullName: 'Camila Demo Salazar', ministry: 'Damas / Dorcas' },
  { fullName: 'Sebastián Demo Pineda', ministry: 'Jóvenes' },
  { fullName: 'Lucía Demo Navarro', ministry: 'Escuela Bíblica' },
  { fullName: 'Gabriel Demo Cárdenas', ministry: 'Caballeros' },
  { fullName: 'Mariana Demo Lozano', ministry: 'Alabanza' },
  { fullName: 'Samuel Demo Quintero', ministry: 'Misiones' },
  { fullName: 'Paula Demo Espinosa', ministry: 'Intercesión' },
  { fullName: 'David Demo Morales', ministry: 'Caballeros' },
  { fullName: 'Elena Demo Herrera', ministry: 'Damas / Dorcas' },
  { fullName: 'Esteban Demo Córdoba', ministry: 'Multimedia' },
  { fullName: 'Isabel Demo Benítez', ministry: 'Obra Social' },
  { fullName: 'Nicolás Demo Serrano', ministry: 'Jóvenes' },
  { fullName: 'Sara Demo Aguirre', ministry: 'Escuela Bíblica' },
  { fullName: 'Felipe Demo Montoya', ministry: 'Ujieres' },
  { fullName: 'Diana Demo Castaño', ministry: 'Damas / Dorcas' },
  { fullName: 'Joaquín Demo Rincón', ministry: 'Caballeros' },
  { fullName: 'Natalia Demo Beltrán', ministry: 'Alabanza' },
  { fullName: 'Tomás Demo Arias', ministry: 'Misiones' },
  { fullName: 'Andrea Demo Suárez', ministry: 'Obra Social' },
  { fullName: 'Héctor Demo Mejía', ministry: 'Caballeros' },
  { fullName: 'Carolina Demo Duarte', ministry: 'Intercesión' },
  { fullName: 'Julián Demo Ortega', ministry: 'Jóvenes' },
  { fullName: 'Mónica Demo Peñaloza', ministry: 'Damas / Dorcas' },
];

const PRAYER_REQUEST_SAMPLES = [
  'Por salud y recuperación pronta en el hogar.',
  'Agradecimiento por provisión laboral este mes.',
  'Por sabiduría en decisiones familiares y estudios.',
  'Por viaje misionero y protección en carretera.',
  'Por sanidad de un familiar y paz en casa.',
  'Acción de gracias por bendición financiera recibida.',
  'Por dirección en nuevo proyecto de trabajo.',
  'Por unidad espiritual de la congregación.',
];

const INCOME_SERVICES = [
  'Culto Dominical Central (Mañana)',
  'Culto Dominical (Tarde/Noche)',
  'Culto de Oración y Estudio Bíblico',
  'Culto de Jóvenes',
  'Escuela Bíblica de Niños',
  'Vigilia de Oración',
];

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

interface ExpenseTemplate {
  category: ExpenseCategory;
  payee: string;
  description: string;
  min: number;
  max: number;
  method: PaymentMethod;
  preferredDay: number;
}

const RECURRING_EXPENSE_TEMPLATES: ExpenseTemplate[] = [
  {
    category: 'pastoral',
    payee: 'Pastor Titular',
    description: 'Sustento pastoral mensual (prueba)',
    min: 1950000,
    max: 2300000,
    method: 'transferencia',
    preferredDay: 27,
  },
  {
    category: 'alquiler_sede',
    payee: 'Inmobiliaria Sede Demo',
    description: 'Canon mensual de arrendamiento del templo',
    min: 540000,
    max: 620000,
    method: 'transferencia',
    preferredDay: 5,
  },
  {
    category: 'servicios_publicos',
    payee: 'Empresas de Energía y Acueducto',
    description: 'Factura de energía eléctrica, agua y gas',
    min: 170000,
    max: 260000,
    method: 'transferencia',
    preferredDay: 14,
  },
  {
    category: 'aporte_denominacion',
    payee: 'Oficina Sede Denominacional',
    description: 'Aporte mensual diezmo de diezmos (Circuito / Sede)',
    min: 220000,
    max: 340000,
    method: 'transferencia',
    preferredDay: 18,
  },
  {
    category: 'mantenimiento_templo',
    payee: 'Ferretería y Aseo Central (Demo)',
    description: 'Insumos de cafetería, aseo y mantenimiento menor',
    min: 65000,
    max: 145000,
    method: 'efectivo',
    preferredDay: 10,
  },
  {
    category: 'papeleria_administracion',
    payee: 'Papelería Institucional (Demo)',
    description: 'Sobres de diezmo, impresiones y papelería de tesorería',
    min: 35000,
    max: 90000,
    method: 'efectivo',
    preferredDay: 12,
  },
  {
    category: 'escuela_infantil',
    payee: 'Librería Cristiana Demo',
    description: 'Guías didácticas y refrigerios escuela bíblica',
    min: 45000,
    max: 110000,
    method: 'efectivo',
    preferredDay: 16,
  },
  {
    category: 'accion_social_mercados',
    payee: 'Supermercado Solidario (Demo)',
    description: 'Mercados de ayuda social para familias necesitadas',
    min: 90000,
    max: 190000,
    method: 'efectivo',
    preferredDay: 20,
  },
  {
    category: 'ministerio_alabanza',
    payee: 'Audio y Sonido Pro (Demo)',
    description: 'Cables, baterías, mantenimiento de micrófonos y consola',
    min: 55000,
    max: 160000,
    method: 'efectivo',
    preferredDay: 22,
  },
  {
    category: 'misiones_evangelismo',
    payee: 'Fondo Misionero Regional',
    description: 'Apoyo a predicador invitado y salida evangelística',
    min: 80000,
    max: 180000,
    method: 'transferencia',
    preferredDay: 24,
  },
  {
    category: 'evento_conferencia',
    payee: 'Centro de Eventos Demo',
    description: 'Logística, refrigerios y taller de formación de líderes',
    min: 95000,
    max: 240000,
    method: 'efectivo',
    preferredDay: 25,
  },
  {
    category: 'otro_gasto',
    payee: 'Caja Menor Operativa',
    description: 'Transporte, mensajería e imprevistos menores',
    min: 30000,
    max: 85000,
    method: 'efectivo',
    preferredDay: 26,
  },
];

// Months (0-indexed: 0=Jan .. 10=Nov) intentionally designed to end in DEFICIT (expenses > incomes)
// so the user can inspect negative monthly balance & budget alert behavior.
// Specifically: Marzo (2), Junio (5), Agosto (7), Octubre (9) are deficit months;
// Ene (0), Feb (1), Abr (3), May (4), Jul (6), Sep (8), Nov (10) are surplus months.
const DEFICIT_MONTH_INDICES = new Set<number>([2, 5, 7, 9]);

function buildBalancedBillsForCash(cashAmount: number): {
  bills: Record<string, number>;
  coins: Record<string, number>;
} {
  let remaining = Math.max(0, Math.round(cashAmount / 1000) * 1000);
  const bills: Record<string, number> = {
    '100000': 0,
    '50000': 0,
    '20000': 0,
    '10000': 0,
    '5000': 0,
    '2000': 0,
  };
  const coins: Record<string, number> = {
    '1000': 0,
    '500': 0,
    '200': 0,
    '100': 0,
    '50': 0,
  };

  for (const denom of [100000, 50000, 20000, 10000, 5000, 2000]) {
    const qty = Math.floor(remaining / denom);
    bills[String(denom)] = qty;
    remaining -= qty * denom;
  }
  if (remaining >= 1000) {
    coins['1000'] = Math.floor(remaining / 1000);
    remaining -= coins['1000'] * 1000;
  }
  return { bills, coins };
}

export function buildInitialSandboxState(
  now: Date = new Date(),
  seed: number = 20261127
): SandboxState {
  const rng = createSeededRandom(seed);
  const year = now.getFullYear();
  const nowIso = now.toISOString();

  const config: ChurchConfig = {
    ...DEFAULT_CHURCH_CONFIG,
    churchName: 'Iglesia Casa de Dios (Modo Prueba)',
    pastorName: 'Pastor Titular',
    tesoreroName: 'Tesorero Principal',
    auxiliar1Name: 'Auxiliar 1',
    auxiliar2Name: 'Auxiliar 2',
    updatedAt: nowIso,
  };

  const members: Member[] = FICTIONAL_MEMBERS_POOL.map((m, idx) => ({
    id: `demo_m_${idx + 1}`,
    fullName: m.fullName,
    documentNumber: String(10000100 + idx + 1),
    phone: `300${String(1000100 + idx + 1)}`,
    email: `miembro${idx + 1}@demo.local`,
    ministry: m.ministry,
    active: true,
    notes: 'Miembro ficticio para pruebas de tesorería',
    createdAt: `${year}-01-02T09:00:00.000Z`,
  }));

  const rawIncomes: Omit<Transaction, 'receiptNumber'>[] = [];
  const rawExpenses: Omit<Transaction, 'receiptNumber'>[] = [];
  const actas: ActaConteo[] = [];
  const auditLogs: AuditLogEntry[] = [];

  // Generate 11 months: Enero (0) through Noviembre (10)
  for (let monthIdx = 0; monthIdx < 11; monthIdx++) {
    const isDeficitMonth = DEFICIT_MONTH_INDICES.has(monthIdx);
    const monthName = MONTH_NAMES_ES[monthIdx];

    // 30 to 40 incomes per month (slightly lighter on deficit months, fuller on surplus months)
    const incomeCount = isDeficitMonth ? randInt(rng, 30, 34) : randInt(rng, 34, 40);
    let monthIncomeTotal = 0;

    for (let i = 0; i < incomeCount; i++) {
      const day = randInt(rng, 1, 28);
      const dateStr = getSafeDayDate(year, monthIdx, day);
      const roll = rng();

      let category: IncomeCategory;
      let amount: number;
      let memberOrPayee: string;
      let description: string;
      let prayerRequest: string | undefined;

      if (roll < 0.56) {
        // Diezmo de miembro
        category = 'diezmo';
        const member = pick(rng, members);
        memberOrPayee = member.fullName;
        const baseMin = isDeficitMonth ? 45000 : 80000;
        const baseMax = isDeficitMonth ? 145000 : 280000;
        amount = roundToThousand(randInt(rng, baseMin, baseMax));
        description = `Diezmo ${monthName.toLowerCase()} (prueba)`;
        if (rng() < 0.28) {
          prayerRequest = pick(rng, PRAYER_REQUEST_SAMPLES);
        }
      } else if (roll < 0.78) {
        // Ofrenda general de culto
        category = 'ofrenda_general';
        memberOrPayee = 'Alfolí / Congregación';
        const baseMin = isDeficitMonth ? 60000 : 110000;
        const baseMax = isDeficitMonth ? 150000 : 270000;
        amount = roundToThousand(randInt(rng, baseMin, baseMax));
        description = `Ofrenda general recolectada en servicio (${monthName})`;
      } else if (roll < 0.87) {
        category = 'pro_templo';
        memberOrPayee = pick(rng, members).fullName;
        amount = roundToThousand(randInt(rng, 40000, isDeficitMonth ? 110000 : 200000));
        description = `Aporte fondo Pro-Templo (${monthName})`;
      } else if (roll < 0.92) {
        category = 'primicias';
        memberOrPayee = pick(rng, members).fullName;
        amount = roundToThousand(randInt(rng, 50000, isDeficitMonth ? 120000 : 220000));
        description = `Ofrenda de primicias (${monthName})`;
      } else if (roll < 0.95) {
        category = 'ofrenda_misionera';
        memberOrPayee = pick(rng, members).fullName;
        amount = roundToThousand(randInt(rng, 30000, 120000));
        description = `Ofrenda misionera y evangelismo (${monthName})`;
      } else if (roll < 0.98) {
        category = 'accion_social';
        memberOrPayee = pick(rng, members).fullName;
        amount = roundToThousand(randInt(rng, 25000, 95000));
        description = `Aporte obra social y misericordia (${monthName})`;
      } else {
        category = pick(rng, ['escuela_dominical', 'ministerio_especifico', 'donacion_especial']);
        memberOrPayee = pick(rng, members).fullName;
        amount = roundToThousand(randInt(rng, 35000, 160000));
        description = `Aporte especial de ministerio (${monthName})`;
      }

      const paymentMethod: PaymentMethod =
        category === 'ofrenda_general'
          ? 'efectivo'
          : rng() < 0.52
          ? 'efectivo'
          : rng() < 0.85
          ? 'transferencia'
          : 'consignacion';

      const recordedByAux = rng() < 0.35;
      monthIncomeTotal += amount;

      rawIncomes.push({
        id: `demo_inc_${year}_${monthIdx + 1}_${i + 1}`,
        type: 'income',
        category,
        amount,
        date: dateStr,
        serviceName: pick(rng, INCOME_SERVICES),
        memberOrPayee,
        paymentMethod,
        description,
        prayerRequest,
        recordedBy: recordedByAux ? 'Auxiliar 1 (Prueba)' : 'Tesorero Principal (Prueba)',
        recordedByRole: recordedByAux ? 'Auxiliar 1' : 'Tesorero Principal',
        recordedByUid: recordedByAux ? 'sandbox-auxiliar1' : 'sandbox-tesorero',
        status: 'aprobado',
        createdAt: `${dateStr}T${String(9 + (i % 10)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}:00.000Z`,
      });
    }

    // Generate 9 to 12 expenses per month
    // On surplus months: keep total expenses clearly BELOW monthIncomeTotal (~65%–82%)
    // On deficit months: push total expenses clearly ABOVE monthIncomeTotal (~115%–140%)
    const expenseCount = randInt(rng, 9, 12);
    const chosenTemplates = RECURRING_EXPENSE_TEMPLATES.slice(0, expenseCount);
    const draftMonthExpenses: {
      template: ExpenseTemplate;
      amount: number;
      day: number;
    }[] = chosenTemplates.map((tpl) => {
      const baseAmount = roundToThousand(randInt(rng, tpl.min, tpl.max));
      const jitterDay = Math.max(1, Math.min(28, tpl.preferredDay + randInt(rng, -2, 2)));
      return { template: tpl, amount: baseAmount, day: jitterDay };
    });

    const rawExpSum = draftMonthExpenses.reduce((sum, item) => sum + item.amount, 0);
    const targetRatio = isDeficitMonth
      ? 1.18 + rng() * 0.2 // 118% - 138% of monthly income -> clear monthly deficit
      : 0.66 + rng() * 0.16; // 66% - 82% of monthly income -> clear monthly surplus
    const targetExpenseTotal = monthIncomeTotal * targetRatio;
    const scaleFactor = rawExpSum > 0 ? targetExpenseTotal / rawExpSum : 1;

    draftMonthExpenses.forEach((entry, idx) => {
      const scaledAmount = roundToThousand(entry.amount * scaleFactor);
      const dateStr = getSafeDayDate(year, monthIdx, entry.day);
      const isExtraordinaryDeficitExpense = isDeficitMonth && idx === draftMonthExpenses.length - 1;

      rawExpenses.push({
        id: `demo_exp_${year}_${monthIdx + 1}_${idx + 1}`,
        type: 'expense',
        category: entry.template.category,
        amount: scaledAmount,
        date: dateStr,
        serviceName: 'Gasto Operativo',
        memberOrPayee: entry.template.payee,
        paymentMethod: entry.template.method,
        description: isExtraordinaryDeficitExpense
          ? `${entry.template.description} — gasto extraordinario ${monthName.toLowerCase()}`
          : `${entry.template.description} (${monthName})`,
        recordedBy: 'Tesorero Principal (Prueba)',
        recordedByRole: 'Tesorero Principal',
        recordedByUid: 'sandbox-tesorero',
        status: 'aprobado',
        createdAt: `${dateStr}T${String(10 + (idx % 8)).padStart(2, '0')}:15:00.000Z`,
      });
    });

    // Generate 1 balanced Acta de Conteo per month (11 actas Jan–Nov)
    const actaDate = getSafeDayDate(year, monthIdx, randInt(rng, 7, 14));
    const diezmosActa = roundToThousand(randInt(rng, 420000, 880000));
    const ofrendasActa = roundToThousand(randInt(rng, 180000, 390000));
    const especialesActa = roundToThousand(randInt(rng, 60000, 220000));
    const grandTotalActa = diezmosActa + ofrendasActa + especialesActa;
    const transfersActa = roundToThousand(grandTotalActa * (0.25 + rng() * 0.2));
    const cashActa = Math.max(0, grandTotalActa - transfersActa);
    const { bills, coins } = buildBalancedBillsForCash(cashActa);
    const exactCashSum =
      Object.entries(bills).reduce((s, [d, q]) => s + Number(d) * q, 0) +
      Object.entries(coins).reduce((s, [d, q]) => s + Number(d) * q, 0);
    const adjustedTransfers = grandTotalActa - exactCashSum;

    actas.push({
      id: `demo_acta_${year}_${monthIdx + 1}`,
      serviceName: 'Culto Dominical Central (Mañana)',
      date: actaDate,
      auxiliar1: 'Auxiliar 1',
      auxiliar2: 'Auxiliar 2',
      tesorero: 'Tesorero Principal',
      bills,
      coins,
      transfersAmount: adjustedTransfers,
      totalDiezmos: diezmosActa,
      totalOfrendas: ofrendasActa,
      totalEspeciales: especialesActa,
      grandTotal: grandTotalActa,
      observations: `Arqueo mensual de prueba (${monthName}) verificado y cuadrado.`,
      recordedBy: 'Tesorero Principal (Prueba)',
      recordedByUid: 'sandbox-tesorero',
      createdAt: `${actaDate}T13:30:00.000Z`,
      verified: true,
      status: 'activa',
    });
  }

  // Sort strictly chronologically (oldest -> newest) BEFORE assigning sequential receipt numbers!
  rawIncomes.sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)
  );
  rawExpenses.sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)
  );

  const numberedIncomes: Transaction[] = rawIncomes.map((tx, idx) => ({
    ...tx,
    receiptNumber: formatConsecutiveNumber('income', idx + 1),
  }));

  const numberedExpenses: Transaction[] = rawExpenses.map((tx, idx) => ({
    ...tx,
    receiptNumber: formatConsecutiveNumber('expense', idx + 1),
  }));

  // Mark 2 realistic sample voided transactions (keeping their consecutive number intact)
  if (numberedIncomes.length > 45) {
    const voidIdx = 40;
    const original = numberedIncomes[voidIdx];
    numberedIncomes[voidIdx] = {
      ...original,
      status: 'anulado',
      voidReason: 'Registro duplicado de prueba detectado en arqueo semanal.',
      voidedBy: 'Tesorero Principal (Prueba)',
      voidedByUid: 'sandbox-tesorero',
      voidedAt: `${original.date}T18:00:00.000Z`,
    };
  }
  if (numberedExpenses.length > 20) {
    const voidIdx = 15;
    const original = numberedExpenses[voidIdx];
    numberedExpenses[voidIdx] = {
      ...original,
      status: 'anulado',
      voidReason: 'Comprobante corregido y reemitido con valor ajustado (prueba).',
      voidedBy: 'Tesorero Principal (Prueba)',
      voidedByUid: 'sandbox-tesorero',
      voidedAt: `${original.date}T18:30:00.000Z`,
    };
  }

  // Add 2 realistic internal Caja -> Banco transfers (consignaciones) to showcase neutral fund movement
  const sampleTransfers: Transaction[] = [
    {
      id: `demo_trl_${year}_1`,
      type: 'transfer',
      category: 'traslado_caja_banco',
      transferDirection: 'cash_to_bank',
      amount: 1200000,
      date: `${year}-05-19`,
      serviceName: 'Traslado Interno Caja ↔ Banco',
      memberOrPayee: 'Consignación Efectivo a Cuenta Bancaria',
      paymentMethod: 'consignacion',
      receiptNumber: 'TRL-0001',
      description: 'Consignación del efectivo recaudado en cultos de mayo a la cuenta corriente (prueba).',
      recordedBy: 'Tesorero Principal (Prueba)',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'sandbox-tesorero',
      status: 'aprobado',
      createdAt: `${year}-05-19T15:30:00.000Z`,
    },
    {
      id: `demo_trl_${year}_2`,
      type: 'transfer',
      category: 'traslado_caja_banco',
      transferDirection: 'cash_to_bank',
      amount: 1500000,
      date: `${year}-11-12`,
      serviceName: 'Traslado Interno Caja ↔ Banco',
      memberOrPayee: 'Consignación Efectivo a Cuenta Bancaria',
      paymentMethod: 'consignacion',
      receiptNumber: 'TRL-0002',
      description: 'Consignación de efectivo de caja general a banco (prueba).',
      recordedBy: 'Tesorero Principal (Prueba)',
      recordedByRole: 'Tesorero Principal',
      recordedByUid: 'sandbox-tesorero',
      status: 'aprobado',
      createdAt: `${year}-11-12T15:30:00.000Z`,
    },
  ];

  // Combine and sort descending by date (newest first) for standard UI display
  const transactions: Transaction[] = [
    ...numberedIncomes,
    ...numberedExpenses,
    ...sampleTransfers,
  ].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
  );

  // Sort actas newest first
  actas.sort((a, b) => b.date.localeCompare(a.date));

  const obligations: Obligation[] = [
    {
      id: 'demo_ob_1',
      title: 'Arriendo Local Iglesia',
      category: 'alquiler_sede',
      payee: 'Inmobiliaria Sede Demo',
      amount: 560000,
      dueDay: 5,
      remindDaysBefore: 2,
      alarmTime: '09:00',
      alarmSound: 'campana',
      alarmEnabled: false,
      active: true,
      notes: 'Obligación fija mensual (modo prueba)',
      lastPaidMonth: `${year}-10`,
      lastPaidDate: `${year}-10-05`,
      createdBy: 'Tesorero Principal (Prueba)',
      createdAt: `${year}-01-02T09:00:00.000Z`,
    },
    {
      id: 'demo_ob_2',
      title: 'Servicios Públicos (Agua, Luz, Gas)',
      category: 'servicios_publicos',
      payee: 'Empresas de Energía y Acueducto',
      amount: 200000,
      dueDay: 15,
      remindDaysBefore: 2,
      alarmTime: '10:00',
      alarmSound: 'pulso_suave',
      alarmEnabled: false,
      active: true,
      lastPaidMonth: `${year}-10`,
      lastPaidDate: `${year}-10-14`,
      createdBy: 'Tesorero Principal (Prueba)',
      createdAt: `${year}-01-02T09:00:00.000Z`,
    },
    {
      id: 'demo_ob_3',
      title: 'Sustento Pastoral',
      category: 'pastoral',
      payee: 'Pastor Titular',
      amount: 2259205,
      dueDay: 28,
      remindDaysBefore: 1,
      alarmTime: '08:30',
      alarmSound: 'campana',
      alarmEnabled: false,
      active: true,
      lastPaidMonth: `${year}-10`,
      lastPaidDate: `${year}-10-27`,
      createdBy: 'Tesorero Principal (Prueba)',
      createdAt: `${year}-01-02T09:00:00.000Z`,
    },
  ];

  const budgets: AnnualBudget[] = [
    {
      id: `budget_${year}`,
      year,
      defaultProjectionPercent: 10,
      openingBalance: 0,
      items: {
        diezmo: { annualAmount: 28000000 },
        ofrenda_general: { annualAmount: 11500000 },
        pro_templo: { annualAmount: 4200000 },
        primicias: { annualAmount: 2400000 },
        ofrenda_misionera: { annualAmount: 1800000 },
        accion_social: { annualAmount: 1200000 },
        pastoral: { annualAmount: 26500000 },
        alquiler_sede: { annualAmount: 6720000 },
        servicios_publicos: { annualAmount: 2600000 },
        aporte_denominacion: { annualAmount: 3600000 },
        mantenimiento_templo: { annualAmount: 1400000 },
        papeleria_administracion: { annualAmount: 840000 },
        accion_social_mercados: { annualAmount: 1600000 },
        evento_conferencia: { annualAmount: 1800000 },
      },
      isFrozen: true,
      frozenAt: `${year}-01-05T10:00:00.000Z`,
      frozenBy: 'Tesorero Principal (Prueba)',
      frozenByUid: 'sandbox-tesorero',
      approvalReference: `Acta Junta Directiva #01-${year}`,
      revisionCount: 1,
      notes: `Presupuesto anual ${year} cargado para pruebas de ejecución Ene–Nov.`,
      updatedBy: 'Tesorero Principal (Prueba)',
      updatedAt: nowIso,
    },
  ];

  const authorizedUsers: AuthorizedUser[] = [
    {
      id: 'tesorero@modo-prueba.local',
      email: 'tesorero@modo-prueba.local',
      displayName: 'Tesorero Principal (Prueba)',
      roleId: 'tesorero',
      roleName: 'Tesorero Principal',
      isAdmin: true,
      active: true,
      addedBy: 'Modo Prueba Local',
      createdAt: `${year}-01-02T09:00:00.000Z`,
      updatedAt: nowIso,
    },
    {
      id: 'auxiliar1@modo-prueba.local',
      email: 'auxiliar1@modo-prueba.local',
      displayName: 'Auxiliar 1 (Prueba)',
      roleId: 'auxiliar1',
      roleName: 'Auxiliar 1',
      isAdmin: false,
      active: true,
      addedBy: 'Modo Prueba Local',
      createdAt: `${year}-01-02T09:00:00.000Z`,
      updatedAt: nowIso,
    },
    {
      id: 'pastor@modo-prueba.local',
      email: 'pastor@modo-prueba.local',
      displayName: 'Pastor / Revisor (Prueba)',
      roleId: 'pastor',
      roleName: 'Pastor / Revisor',
      isAdmin: true,
      active: true,
      addedBy: 'Modo Prueba Local',
      createdAt: `${year}-01-02T09:00:00.000Z`,
      updatedAt: nowIso,
    },
    {
      id: 'revisor@modo-prueba.local',
      email: 'revisor@modo-prueba.local',
      displayName: 'Revisor Fiscal (Prueba)',
      roleId: 'revisor',
      roleName: 'Revisor Fiscal (Solo Lectura)',
      isAdmin: false,
      active: true,
      addedBy: 'Modo Prueba Local',
      createdAt: `${year}-01-02T09:00:00.000Z`,
      updatedAt: nowIso,
    },
  ];

  auditLogs.push(
    {
      id: 'demo_audit_seed_1',
      action: 'acta_created',
      entityType: 'acta',
      entityId: actas[0]?.id || 'demo_acta',
      summary: `Entorno de prueba Ene–Nov generado: ${numberedIncomes.length} ingresos (${numberedIncomes[0]?.receiptNumber}–${numberedIncomes[numberedIncomes.length - 1]?.receiptNumber}) y ${numberedExpenses.length} egresos.`,
      actorName: 'Tesorero Principal (Prueba)',
      actorEmail: 'tesorero@modo-prueba.local',
      actorRole: 'Tesorero Principal',
      actorUid: 'sandbox-tesorero',
      createdAt: nowIso,
    },
    {
      id: 'demo_audit_seed_2',
      action: 'transaction_voided',
      entityType: 'transaction',
      entityId: numberedIncomes[40]?.id || 'demo_inc_void',
      summary: `Anuló ingreso ${numberedIncomes[40]?.receiptNumber || 'ING-0041'} de prueba manteniendo el consecutivo`,
      reason: 'Registro duplicado de prueba detectado en arqueo semanal.',
      actorName: 'Tesorero Principal (Prueba)',
      actorEmail: 'tesorero@modo-prueba.local',
      actorRole: 'Tesorero Principal',
      actorUid: 'sandbox-tesorero',
      createdAt: `${year}-06-15T18:00:00.000Z`,
    }
  );

  return {
    config,
    transactions,
    actas,
    members,
    obligations,
    budgets,
    reconciliations: [],
    authorizedUsers,
    auditLogs,
  };
}

export function loadSandboxState(): SandboxState {
  try {
    const raw = window.localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SandboxState>;
      const fallback = buildInitialSandboxState();
      return {
        config: parsed.config || fallback.config,
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : fallback.transactions,
        actas: Array.isArray(parsed.actas) ? parsed.actas : fallback.actas,
        members: Array.isArray(parsed.members) ? parsed.members : fallback.members,
        obligations: Array.isArray(parsed.obligations) ? parsed.obligations : fallback.obligations,
        budgets: Array.isArray(parsed.budgets)
          ? parsed.budgets.map((b) =>
              b &&
              b.isFrozen === undefined &&
              typeof b.notes === 'string' &&
              b.notes.includes('cargado para pruebas de ejecución Ene–Nov')
                ? {
                    ...b,
                    defaultProjectionPercent:
                      Number(b.defaultProjectionPercent) || 10,
                    isFrozen: true,
                    frozenAt: `${b.year}-01-05T10:00:00.000Z`,
                    frozenBy: 'Tesorero Principal (Prueba)',
                    frozenByUid: 'sandbox-tesorero',
                    approvalReference: `Acta Junta Directiva #01-${b.year}`,
                    revisionCount: 1,
                  }
                : b
            )
          : fallback.budgets,
        reconciliations: Array.isArray(parsed.reconciliations) ? parsed.reconciliations : [],
        authorizedUsers: Array.isArray(parsed.authorizedUsers)
          ? parsed.authorizedUsers
          : fallback.authorizedUsers,
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : fallback.auditLogs,
      };
    }
  } catch {
    // Ignore storage read/parse errors and fall back to fresh seed data
  }
  const initial = buildInitialSandboxState();
  saveSandboxState(initial);
  return initial;
}

export function saveSandboxState(state: SandboxState): void {
  try {
    window.localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors in sandbox mode
  }
}

export function resetSandboxState(randomizeSeed: boolean = true): SandboxState {
  const nextSeed = randomizeSeed
    ? Math.floor(Date.now() % 2147483647) || 20261127
    : 20261127;
  const fresh = buildInitialSandboxState(new Date(), nextSeed);
  saveSandboxState(fresh);
  return fresh;
}

export function getSavedSandboxRole(): UserRoleId | null {
  try {
    const raw = window.sessionStorage.getItem(SANDBOX_ROLE_STORAGE_KEY);
    if (
      raw === 'tesorero' ||
      raw === 'auxiliar1' ||
      raw === 'auxiliar2' ||
      raw === 'pastor' ||
      raw === 'revisor'
    ) {
      return raw;
    }
    // Purge legacy localStorage sandbox role key if present
    window.localStorage.removeItem(SANDBOX_ROLE_STORAGE_KEY);
  } catch {
    // ignore
  }
  return null;
}

export function setSavedSandboxRole(roleId: UserRoleId | null): void {
  try {
    window.localStorage.removeItem(SANDBOX_ROLE_STORAGE_KEY);
    if (!roleId) {
      window.sessionStorage.removeItem(SANDBOX_ROLE_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(SANDBOX_ROLE_STORAGE_KEY, roleId);
    }
  } catch {
    // ignore
  }
}

export function allocateSandboxReceiptNumbers(
  type: TransactionType,
  count: number,
  currentTransactions: Transaction[]
): string[] {
  const safeCount = Math.max(1, Math.min(200, Math.floor(count)));
  const start = getMaxConsecutiveNumber(currentTransactions, type);
  const results: string[] = [];
  for (let i = 1; i <= safeCount; i++) {
    results.push(formatConsecutiveNumber(type, start + i));
  }
  return results;
}

export function buildSandboxAuditEntry(params: {
  action: AuditActionType;
  entityType: AuditLogEntry['entityType'];
  entityId: string;
  summary: string;
  reason?: string;
  beforeData?: string;
  afterData?: string;
  session: AppUserSession;
}): AuditLogEntry {
  return {
    id: `audit_demo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    summary: params.summary.slice(0, 400),
    reason: params.reason ? params.reason.slice(0, 400) : undefined,
    beforeData: params.beforeData ? params.beforeData.slice(0, 1500) : undefined,
    afterData: params.afterData ? params.afterData.slice(0, 1500) : undefined,
    actorName: params.session.name || 'Usuario de Prueba',
    actorEmail: params.session.email || 'prueba@modo-prueba.local',
    actorRole: params.session.role || 'Tesorero Principal',
    actorUid: params.session.uid || 'sandbox-tesorero',
    createdAt: new Date().toISOString(),
  };
}
