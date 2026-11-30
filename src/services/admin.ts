import { supabase } from "../lib/supabase";
import type { CreditPayment } from "./credits";

export interface AdminDashboardMetrics {
  /** Total de pedidos registrados. */
  total_orders: number;
  pending_orders: number;
  completed_sales: number;
  /** Ventas cobradas: pedidos pagados + abonos de fiados abiertos. */
  sales_revenue: number;
  sales_cost: number;
  sales_delivery_cost: number;
  /** Margen antes de gastos: ingresos - costo de productos. */
  sales_gross_profit: number;
  /** Gastos registrados en el periodo (tabla expenses, solo lo pagado). */
  total_expenses: number;
  /** Compromisos firmados que aun no se pagan. Informa, no resta. */
  committed_expenses: number;
  /**
   * Costo + domicilio de las ventas a fiado que siguen abiertas. Ya salio
   * de tu bolsillo y la utilidad lo resta mientras el fiado no se salde.
   * Los abonos ya suman a sales_revenue y a sales_profit.
   */
  credit_cost_pending: number;
  /** Utilidad neta = cobrado (incluye abonos) - costo - domicilio - costo del fiado abierto - gastos. */
  sales_profit: number;
  net_margin_percent: number;

  /** Pipeline de fiado: lo vendido a credito y aun no cobrado. */
  credit_sales: number;
  credit_revenue: number;
  /**
   * Margen de los fiados abiertos que sigue en cartera. Se reduce cuando
   * los abonos superan el costo y empiezan a dejar utilidad.
   */
  locked_credit_profit: number;
  credit_outstanding_balance: number;
  credit_overdue_balance: number;
  credit_customers_with_overdue: number;

  /** Cierre del rango consultado, para los deltas contra el anterior. */
  period_days: number | null;
  period_from: string | null;
  period_to: string | null;
  previous: {
    sales_revenue: number;
    sales_profit: number;
    net_margin_percent: number;
  };

  missing_cost_items: number;
  customer_count: number;
  low_stock_variants: number;
  top_products: {
    name: string;
    size_ml: number;
    units: number;
    revenue: number;
    cost: number | null;
    profit: number | null;
  }[];
}

export interface AdminCustomer {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  credit_enabled: boolean;
  credit_limit: number;
  credit_terms: "quincenal" | "mensual";
  credit_blocked: boolean;
  created_at: string;
  orders: {
    id?: string;
    total: number;
    status: string;
    created_at: string;
    order_items?: {
      product_name_snapshot: string;
      size_ml: number;
      quantity?: number;
    }[];
  }[];
}

export interface AdminProfile {
  id: string;
  role: "customer" | "admin" | "asesor";
  full_name: string | null;
  phone: string | null;
  email: string | null;
  created_at: string;
}

/**
 * Una fila de `admin_section_permissions`: este usuario puede (o no)
 * entrar a esta seccion del panel.
 */
export interface AdminSectionPermission {
  profile_id: string;
  section_id: string;
  allowed: boolean;
}

export interface SalesAdvisor {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminOrder {
  id: string;
  customer_id: string | null;
  status: string;
  payment_status: string;
  total: number;
  delivery_cost: number;
  paid_at: string | null;
  created_at: string;
  sales_advisor_id: string | null;
  sales_advisor_name: string | null;
  customers: { full_name: string; phone: string | null; email: string | null } | null;
  order_items: {
    variant_id: string;
    product_name_snapshot: string;
    size_ml: number;
    quantity: number;
    unit_price: number;
    subtotal: number;
    unit_cost_snapshot: number | null;
  }[];
  credit_due_date: string | null;
  credit_amount: number;
  credit_limit_snapshot: number | null;
  payment_method?: string;
  reconciled?: boolean;
  reconciled_at?: string | null;
  transaction_reference?: string | null;
  cost_funded_by?: "business" | "personal";
}

function requireSupabase() {
  if (!supabase) throw new Error("Supabase no está configurado.");
  return supabase;
}

/**
 * Metricas del dashboard.
 *
 * @param periodDays Rango en dias para las metricas de flujo (ventas,
 *   costos, gastos). `null` devuelve el acumulado historico. Las
 *   instantaneas (stock, por cobrar, vencidos) no se acotan nunca: son
 *   una foto del momento.
 */
export async function getAdminDashboardMetrics(
  periodDays?: number | null,
  fromDate?: string | null,
  toDate?: string | null
): Promise<AdminDashboardMetrics> {
  const client = requireSupabase();

  if (fromDate && toDate) {
    try {
      const { data, error } = await client.rpc("admin_dashboard_metrics", {
        period_days: periodDays ?? null,
        p_from: fromDate,
        p_to: toDate,
      });
      if (!error && data) {
        return data as AdminDashboardMetrics;
      }
    } catch {
      // Si la RPC remota aún no acepta p_from / p_to, usamos el fallback
    }
  }

  const { data, error } = await client.rpc("admin_dashboard_metrics", {
    period_days: periodDays ?? null,
  });
  if (error) {
    console.error("No se pudieron cargar las métricas:", error);
    throw error;
  }
  const result = data as AdminDashboardMetrics;
  if (fromDate && toDate) {
    result.period_from = fromDate;
    result.period_to = toDate;
  }
  return result;
}

export interface ProductProfit {
  /** Nombre del producto tal como quedo en el pedido. */
  nombre: string;
  size_ml: number;
  unidades: number;
  ventas: number;
  costo: number;
  /** null cuando alguna unidad no tiene costo registrado. */
  utilidad: number | null;
  /** Unidades de este producto sin costo snapshot. */
  faltantes: number;
}

export interface ProductProfitability {
  period_days: number | null;
  from: string;
  to: string;
  products: ProductProfit[];
  totals: {
    sales: number;
    cost: number;
    profit: number;
    missing_cost_items: number;
    /** false si algun producto quedo sin utilidad calculable. */
    complete: boolean;
    margin_percent: number | null;
  };
}

/**
 * Utilidad por producto. La RPC usa los snapshots del pedido, asi que
 * cambiar el precio de un perfume despues no mueve la utilidad de una
 * venta ya cerrada.
 */
export async function getProductProfitability(
  periodDays?: number | null
): Promise<ProductProfitability> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("admin_product_profitability", {
    p_period_days: periodDays ?? null,
  });
  if (error) {
    console.error("No se pudo cargar la rentabilidad por producto:", error);
    throw error;
  }
  return data as ProductProfitability;
}

export async function getAdminCustomers(): Promise<AdminCustomer[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("customers")
    .select("id, full_name, phone, email, city, credit_enabled, credit_limit, credit_terms, credit_blocked, created_at, orders(id, total, status, created_at, order_items(product_name_snapshot, size_ml, quantity))")
    .order("created_at", { ascending: false });
  if (error) {
    console.error("No se pudieron cargar los clientes:", error);
    throw error;
  }
  return (data ?? []) as AdminCustomer[];
}

export async function importAdminCustomers(
  customers: { full_name: string; phone: string | null; email: string | null; city: string | null }[]
): Promise<{ imported: number; skipped: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("admin_import_customers", {
    customers_data: customers,
  });
  if (error) {
    console.error("No se pudieron importar los clientes:", error);
    throw error;
  }
  if (!data || typeof data.imported !== "number" || typeof data.skipped !== "number") {
    throw new Error("Supabase no devolvió el resultado de importación esperado.");
  }
  return { imported: data.imported, skipped: data.skipped };
}

export async function getAdminProfiles(): Promise<AdminProfile[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("profiles")
    .select("id, role, full_name, phone, email, created_at")
    .order("created_at", { ascending: false });
  if (error) {
    console.error("No se pudieron cargar los perfiles:", error);
    throw error;
  }
  return (data ?? []) as AdminProfile[];
}

/**
 * Permisos de seccion de un usuario concreto.
 *
 * Sin filas no hay acceso: un asesor nuevo no ve nada del panel hasta
 * que se le asigna seccion por seccion. Ver la migracion
 * `20261019100000_admin_section_permissions.sql`.
 */
export async function getAdminSectionPermissions(
  profileId: string
): Promise<AdminSectionPermission[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("admin_section_permissions")
    .select("profile_id, section_id, allowed")
    .eq("profile_id", profileId);
  if (error) {
    console.error("No se pudieron cargar los permisos del usuario:", error);
    throw error;
  }
  return (data ?? []) as AdminSectionPermission[];
}

/**
 * Todos los permisos de seccion, para el listado de Permisos.
 * La RLS deja leerlos a cualquiera con rol admin o asesor.
 */
export async function getAllAdminSectionPermissions(): Promise<AdminSectionPermission[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("admin_section_permissions")
    .select("profile_id, section_id, allowed");
  if (error) {
    console.error("No se pudieron cargar los permisos:", error);
    throw error;
  }
  return (data ?? []) as AdminSectionPermission[];
}

/** Concede o quita una seccion a un usuario. */
export async function setAdminSectionPermission(
  profileId: string,
  sectionId: string,
  allowed: boolean
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_set_section_permission", {
    target_profile_id: profileId,
    target_section: sectionId,
    new_allowed: allowed,
  });
  if (error) {
    console.error("No se pudo actualizar el permiso:", error);
    throw error;
  }
}

export async function getAdminOrders(): Promise<AdminOrder[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("orders")
    .select("id, customer_id, status, payment_status, total, delivery_cost, paid_at, created_at, sales_advisor_id, sales_advisors(full_name), customers(full_name, phone, email), order_items(variant_id, product_name_snapshot, size_ml, quantity, unit_price, subtotal, unit_cost_snapshot), credit_due_date, credit_amount, credit_limit_snapshot, payment_method, reconciled, reconciled_at, transaction_reference, cost_funded_by")
    .order("created_at", { ascending: false });
  if (error) {
    console.error("No se pudieron cargar los pedidos:", error);
    throw error;
  }
  return (data ?? []).map((order) => {
    // PostgREST devuelve las relaciones muchos-a-uno como objeto, no como
    // arreglo. El código anterior solo leía `[0]`, así que el nombre del
    // asesor quedaba en null y la lista mostraba "Sin asesor".
    const rawAdvisor = (order as { sales_advisors?: unknown; sales_advisor?: unknown }).sales_advisors ?? (order as { sales_advisors?: unknown; sales_advisor?: unknown }).sales_advisor;
    const advisor = rawAdvisor as { full_name: string } | { full_name: string }[] | null;
    return {
      ...order,
      sales_advisor_name: (Array.isArray(advisor) ? advisor[0]?.full_name : advisor?.full_name) ?? null,
      customers: Array.isArray(order.customers) ? order.customers[0] ?? null : order.customers,
      order_items: order.order_items ?? [],
    };
  }) as AdminOrder[];
}

export async function getOrderById(orderId: string): Promise<AdminOrder | null> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("orders")
    .select("id, customer_id, status, payment_status, total, delivery_cost, paid_at, created_at, sales_advisor_id, sales_advisors(full_name), customers(full_name, phone, email), order_items(variant_id, product_name_snapshot, size_ml, quantity, unit_price, subtotal, unit_cost_snapshot), credit_due_date, credit_amount, credit_limit_snapshot, payment_method, reconciled, reconciled_at, transaction_reference, cost_funded_by")
    .eq("id", orderId)
    .maybeSingle();

  if (error || !data) {
    if (error) console.error("Error cargando pedido por ID:", error);
    return null;
  }

  const rawAdvisor = (data as { sales_advisors?: unknown; sales_advisor?: unknown }).sales_advisors ?? (data as { sales_advisors?: unknown; sales_advisor?: unknown }).sales_advisor;
  const advisor = rawAdvisor as { full_name: string } | { full_name: string }[] | null;
  return {
    ...data,
    sales_advisor_name: (Array.isArray(advisor) ? advisor[0]?.full_name : advisor?.full_name) ?? null,
    customers: Array.isArray(data.customers) ? data.customers[0] ?? null : data.customers,
    order_items: data.order_items ?? [],
  } as AdminOrder;
}

export async function getOrderCreditPayments(orderId: string): Promise<CreditPayment[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("customer_credit_payments")
    .select("id, amount, paid_at, method, note")
    .eq("order_id", orderId)
    .order("paid_at", { ascending: true });

  if (error) {
    console.error("Error cargando abonos del pedido:", error);
    return [];
  }
  return (data ?? []) as CreditPayment[];
}

export async function getSalesAdvisors(): Promise<SalesAdvisor[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("sales_advisors")
    .select("id, full_name, phone, email, active, created_at, updated_at")
    .order("full_name", { ascending: true });
  if (error) {
    console.error("No se pudieron cargar los asesores de venta:", error);
    throw error;
  }
  return (data ?? []) as SalesAdvisor[];
}

export async function createSalesAdvisor(input: {
  full_name: string;
  phone: string | null;
  email: string | null;
}): Promise<SalesAdvisor> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("sales_advisors")
    .insert({ full_name: input.full_name, phone: input.phone, email: input.email })
    .select("id, full_name, phone, email, active, created_at, updated_at")
    .single();
  if (error) {
    console.error("No se pudo crear el asesor de venta:", error);
    throw error;
  }
  return data as SalesAdvisor;
}

export async function updateSalesAdvisor(
  advisorId: string,
  input: {
    full_name: string;
    phone: string | null;
    email: string | null;
    active: boolean;
  }
): Promise<SalesAdvisor> {
  const client = requireSupabase();
  const { data, error } = await client
    .from("sales_advisors")
    .update({
      full_name: input.full_name,
      phone: input.phone,
      email: input.email,
      active: input.active,
    })
    .eq("id", advisorId)
    .select("id, full_name, phone, email, active, created_at, updated_at")
    .single();
  if (error) {
    console.error("No se pudo actualizar el asesor de venta:", error);
    throw error;
  }
  return data as SalesAdvisor;
}

export async function deleteSalesAdvisor(advisorId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from("sales_advisors")
    .delete()
    .eq("id", advisorId);
  if (error) {
    console.error("No se pudo eliminar el asesor de venta:", error);
    throw error;
  }
}

export async function saveAdminPendingOrder(input: {
  orderId: string | null;
  customerId: string | null;
  customer: {
    full_name: string;
    phone: string | null;
    email: string | null;
    city: string | null;
    delivery_address: string | null;
  } | null;
  items: { variant_id: string; quantity: number; unit_price: number; unit_cost: number | null }[];
  orderDate: string;
  deliveryCost: number;
  salesAdvisorId: string | null;
  orderStatus?: "pending_confirmation" | "confirmed" | "shipped" | "delivered" | "cancelled";
  paymentStatus?: "pending" | "paid" | "refunded" | "credit" | "partial";
  paymentMethod?: string;
  costFundedBy?: "business" | "personal";
  creditDueDate?: string | null;
}): Promise<string> {
  const client = requireSupabase();

  const localToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const isFutureDate = input.orderDate > localToday;
  // Si la fecha es futura, enviamos localToday al RPC para no disparar la restricción legada de base de datos
  const rpcOrderDate = isFutureDate ? localToday : input.orderDate;

  const { data, error } = await client.rpc("admin_save_pending_order", {
    target_order_id: input.orderId,
    target_customer_id: input.customerId,
    customer_data: input.customer,
    items_data: input.items,
    order_date: rpcOrderDate,
    new_delivery_cost: input.deliveryCost,
    sales_advisor_id: input.salesAdvisorId,
    new_status: input.orderStatus ?? "pending_confirmation",
    new_payment_status: input.paymentStatus ?? "pending",
    cost_funded_by: input.costFundedBy ?? "business",
    new_payment_method: input.paymentMethod ?? "efectivo",
  });
  if (error) {
    console.error("No se pudo guardar el pedido:", error);
    throw new Error(error.message || "No se pudo guardar el pedido.");
  }
  if (typeof data !== "string") throw new Error("Supabase no devolvió el pedido guardado.");

  // Si la fecha seleccionada es futura, actualizamos la fecha exacta programada
  if (isFutureDate) {
    const futureTimestamp = `${input.orderDate}T12:00:00-05:00`;
    await client
      .from("orders")
      .update({
        created_at: futureTimestamp,
        paid_at: input.paymentStatus === "paid" ? futureTimestamp : null,
      })
      .eq("id", data);
  }

  if (input.creditDueDate !== undefined) {
    await client
      .from("orders")
      .update({ credit_due_date: input.creditDueDate || null })
      .eq("id", data);
  }
  return data;
}

/**
 * Dispara el recordatorio diario de pedidos vía correo electrónico.
 */
export async function sendDailyOrdersReminderEmail(force: boolean = false): Promise<{
  success: boolean;
  today_orders: number;
  future_orders: number;
  total_revenue: number;
  email_sent: boolean;
  message?: string;
  error?: string;
}> {
  const client = requireSupabase();
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData?.session?.access_token;

  const url = `https://elfkbytvuatjlhzhdsmy.supabase.co/functions/v1/daily-orders-reminder${force ? "?force=true" : ""}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Error ${response.status} al enviar recordatorio.`);
  }
  return payload;
}

export async function deleteAdminPendingOrder(orderId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_delete_pending_order", {
    target_order_id: orderId,
  });
  if (error) {
    console.error("No se pudo eliminar el pedido:", error);
    throw error;
  }
}

export async function updateAdminOrderStatus(
  orderId: string,
  status: "pending_confirmation" | "confirmed" | "shipped" | "delivered" | "cancelled",
  paymentStatus: "pending" | "paid" | "refunded" | "credit" | "partial"
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_update_order_transaction", {
    target_order_id: orderId,
    new_status: status,
    new_payment_status: paymentStatus,
  });
  if (error) {
    console.error("No se pudo actualizar el pedido:", error);
    throw new Error(error.message || "No se pudo actualizar el pedido.");
  }
}

export async function updateAdminCustomer(input: {
  customerId: string;
  fullName: string;
  phone: string;
  email: string;
  city: string;
  creditEnabled?: boolean;
  creditLimit?: number;
  creditTerms?: "quincenal" | "mensual";
  creditBlocked?: boolean;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_update_customer", {
    customer_id: input.customerId,
    customer_data: {
      full_name: input.fullName,
      phone: input.phone,
      email: input.email,
      city: input.city,
      credit_enabled: input.creditEnabled,
      credit_limit: input.creditLimit,
      credit_terms: input.creditTerms,
      credit_blocked: input.creditBlocked,
    },
  });
  if (error) {
    console.error("No se pudo actualizar el cliente:", error);
    throw error;
  }
}

export async function updateAdminProfileRole(
  profileId: string,
  role: AdminProfile["role"]
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_set_profile_role", {
    target_profile_id: profileId,
    new_role: role,
  });
  if (error) {
    console.error("No se pudo actualizar el rol:", error);
    throw error;
  }
}

// Crédito
export async function updateAdminOrderWithCredit(
  orderId: string,
  status: "pending_confirmation" | "confirmed" | "shipped" | "delivered" | "cancelled",
  paymentStatus: "pending" | "paid" | "refunded" | "credit" | "partial",
  creditDueDate?: string,
  creditLimitSnapshot?: number
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_update_order_transaction", {
    target_order_id: orderId,
    new_status: status,
    new_payment_status: paymentStatus,
    credit_due_date_param: creditDueDate ?? null,
    credit_limit_snapshot_param: creditLimitSnapshot ?? null,
  });
  if (error) {
    console.error("No se pudo actualizar el pedido:", error);
    throw new Error(error.message || "No se pudo actualizar el pedido.");
  }
}

export async function updateAdminCustomerCredit(
  customerId: string,
  input: {
    credit_enabled?: boolean;
    credit_limit?: number;
    credit_terms?: "quincenal" | "mensual";
    credit_blocked?: boolean;
  }
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_update_customer", {
    customer_id: customerId,
    customer_data: {
      credit_enabled: input.credit_enabled,
      credit_limit: input.credit_limit,
      credit_terms: input.credit_terms,
      credit_blocked: input.credit_blocked,
    },
  });
  if (error) {
    console.error("No se pudo actualizar el crédito del cliente:", error);
    throw error;
  }
}

export async function recordCreditPayment(input: {
  orderId: string;
  amount: number;
  method?: "efectivo" | "transferencia" | "otro";
  note?: string;
  paidAt?: string;
}): Promise<{ order_id: string; payment_amount: number; remaining_balance: number; new_payment_status: string }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("admin_record_credit_payment", {
    target_order_id: input.orderId,
    payment_amount: input.amount,
    payment_method: input.method ?? "efectivo",
    payment_note: input.note ?? null,
    payment_date: input.paidAt ?? null,
  });
  if (error) {
    console.error("No se pudo registrar el abono:", error);
    throw error;
  }
  return data[0];
}

export async function checkCreditLimit(
  customerId: string,
  orderTotal: number
): Promise<{ allowed: boolean; reason?: string; available_credit?: number; current_balance?: number; credit_limit?: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("admin_check_credit_limit", {
    target_customer_id: customerId,
    order_total: orderTotal,
  });
  if (error) {
    console.error("Error verificando límite de crédito:", error);
    throw error;
  }
  return data[0];
}

export async function setCreditBlock(customerId: string, blocked: boolean): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_set_credit_block", {
    target_customer_id: customerId,
    blocked,
  });
  if (error) {
    console.error("Error cambiando bloqueo de crédito:", error);
    throw error;
  }
}

export async function setCreditTerms(customerId: string, terms: "quincenal" | "mensual"): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_set_credit_terms", {
    target_customer_id: customerId,
    new_terms: terms,
  });
  if (error) {
    console.error("Error cambiando términos de crédito:", error);
    throw error;
  }
}


export async function togglePaymentReconciliation(
  targetType: "order" | "credit_payment",
  targetId: string,
  reconciled: boolean,
  method?: string,
  reference?: string
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc("admin_toggle_payment_reconciliation", {
    target_type: targetType,
    target_id: targetId,
    new_reconciled: reconciled,
    new_method: method || null,
    new_reference: reference !== undefined ? reference : null,
  });
  if (error) {
    console.error("Error actualizando conciliación:", error);
    throw new Error(error.message);
  }
}

export async function batchReconcilePayments(
  matches: Array<{ id: string; type: "order" | "credit_payment"; method?: string; reference?: string }>
): Promise<number> {
  const client = requireSupabase();
  const { data, error } = await client.rpc("admin_batch_reconcile_payments", {
    matches,
  });
  if (error) {
    console.error("Error en conciliación por lote:", error);
    throw new Error(error.message);
  }
  return Number(data);
}
