import { useState, useEffect, useRef, useMemo } from "react";
import { toPng, toBlob } from "html-to-image";
import {
  X,
  Printer,
  Download,
  Copy,
  Check,
  MessageCircle,
  Plus,
  Trash2,
  Calendar,
  Package,
  Clock,
  Sparkles,
} from "lucide-react";
import type { AdminOrder } from "../../services/admin";
import type { CreditOrderSummary, CreditPayment } from "../../services/credits";
import { getOrderById, getOrderCreditPayments } from "../../services/admin";
import "./order-invoice.css";

interface InvoiceItem {
  id: string;
  name: string;
  size_ml: number | string;
  quantity: number;
  unit_price: number;
}

interface OrderInvoiceModalProps {
  order?: AdminOrder | null;
  creditOrder?: CreditOrderSummary | null;
  onClose: () => void;
  whatsappNumber?: string;
  storeName?: string;
}

const formatCop = (value: number) =>
  "$" +
  Math.round(value)
    .toLocaleString("es-CO");

const parseNumber = (text: string | number) => {
  const clean = String(text).replace(/[^\d]/g, "");
  const val = parseInt(clean, 10);
  return isNaN(val) ? 0 : val;
};

export default function OrderInvoiceModal({
  order: initialOrder,
  creditOrder,
  onClose,
  whatsappNumber = "+57 310 231 8786",
  storeName = "Perfumes SAAD",
}: OrderInvoiceModalProps) {
  const ticketRef = useRef<HTMLDivElement | null>(null);

  // Datos completos del pedido
  const [fullOrder, setFullOrder] = useState<AdminOrder | null>(initialOrder ?? null);
  const [recordedPayments, setRecordedPayments] = useState<CreditPayment[]>(creditOrder?.payments ?? []);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);

  // Modo: "contado" o "credito"
  const isInitiallyCredit = Boolean(
    creditOrder ||
      initialOrder?.payment_status === "credit" ||
      initialOrder?.payment_status === "partial" ||
      (initialOrder?.credit_amount ?? 0) > 0
  );
  const [mode, setMode] = useState<"contado" | "credito">(isInitiallyCredit ? "credito" : "contado");

  // Campos principales de la factura
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => {
    const rawId = initialOrder?.id ?? creditOrder?.order_id ?? "";
    const code = rawId.slice(0, 8).toUpperCase() || "0001";
    return `SAAD-${code}`;
  });

  const [customerName, setCustomerName] = useState<string>(
    initialOrder?.customers?.full_name ?? creditOrder?.customer_name ?? "Cliente"
  );

  const [customerPhone, setCustomerPhone] = useState<string>(
    initialOrder?.customers?.phone ?? creditOrder?.customer_phone ?? ""
  );

  const [issueDate, setIssueDate] = useState<string>(() => {
    const baseDate = initialOrder?.created_at ?? creditOrder?.created_at;
    const d = baseDate ? new Date(baseDate) : new Date();
    return d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
  });

  const [deliveryInfo, setDeliveryInfo] = useState<string>(() => {
    if (initialOrder?.status === "delivered") {
      const d = initialOrder.paid_at ? new Date(initialOrder.paid_at) : new Date(initialOrder.created_at);
      return `Entregado el ${d.toLocaleDateString("es-CO", { day: "numeric", month: "long" })}`;
    }
    if (initialOrder?.status === "shipped") return "En camino con mensajero";
    if (initialOrder?.status === "confirmed") return "Confirmado · Listo para despacho";
    return "En proceso";
  });

  const [advisorName, setAdvisorName] = useState<string>(
    initialOrder?.sales_advisor_name ?? "Elias Saad Castro"
  );

  // Lista de Ítems del Pedido
  const [items, setItems] = useState<InvoiceItem[]>(() => {
    if (initialOrder?.order_items && initialOrder.order_items.length > 0) {
      return initialOrder.order_items.map((oi, idx) => ({
        id: oi.variant_id || `item-${idx}`,
        name: oi.product_name_snapshot || "Perfume",
        size_ml: oi.size_ml || 100,
        quantity: oi.quantity || 1,
        unit_price: Number(oi.unit_price || 0),
      }));
    }
    return [
      {
        id: "item-1",
        name: "Perfume Exclusivo",
        size_ml: 100,
        quantity: 1,
        unit_price: initialOrder?.total ?? creditOrder?.total ?? 180000,
      },
    ];
  });

  // Totales
  const [discount, setDiscount] = useState<number>(0);
  const [deliveryCost, setDeliveryCost] = useState<number>(Number(initialOrder?.delivery_cost ?? 0));
  const [paymentMethod, setPaymentMethod] = useState<string>(initialOrder?.payment_method ?? "Nequi");
  const [paymentStatus, setPaymentStatus] = useState<string>(
    initialOrder?.payment_status === "paid" || creditOrder?.status === "paid" ? "Pagado" : "Pendiente"
  );

  // Datos específicos de crédito
  const [initialPayment, setInitialPayment] = useState<number>(0);
  const [surchargePercent, setSurchargePercent] = useState<number>(0);
  const [installmentsCount, setInstallmentsCount] = useState<number>(2);
  const [frequency, setFrequency] = useState<string>("Quincenal");
  const [dueDate, setDueDate] = useState<string>(() => {
    const rawDue = initialOrder?.credit_due_date ?? creditOrder?.credit_due_date;
    if (rawDue) {
      const d = new Date(rawDue + "T12:00:00");
      return d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
    }
    const d = new Date(Date.now() + 15 * 864e5);
    return d.toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
  });

  const [paymentsReceived, setPaymentsReceived] = useState<number>(() => {
    if (creditOrder?.paid_amount) return creditOrder.paid_amount;
    return 0;
  });

  // Estados de exportación
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isCopied, setIsCopied] = useState<boolean>(false);

  // Cargar detalles en caso de que solo se haya pasado creditOrder
  useEffect(() => {
    const rawId = initialOrder?.id ?? creditOrder?.order_id;
    if (!rawId) return;
    const orderId: string = rawId;

    let active = true;
    async function loadData(targetId: string) {
      setLoadingDetails(true);
      try {
        if (!initialOrder) {
          const ord = await getOrderById(targetId);
          if (active && ord) {
            setFullOrder(ord);
            setCustomerName(ord.customers?.full_name ?? creditOrder?.customer_name ?? "Cliente");
            setCustomerPhone(ord.customers?.phone ?? creditOrder?.customer_phone ?? "");
            setAdvisorName(ord.sales_advisor_name ?? "Elias Saad Castro");
            setDeliveryCost(Number(ord.delivery_cost ?? 0));
            if (ord.order_items && ord.order_items.length > 0) {
              setItems(
                ord.order_items.map((oi, idx) => ({
                  id: oi.variant_id || `item-${idx}`,
                  name: oi.product_name_snapshot || "Perfume",
                  size_ml: oi.size_ml || 100,
                  quantity: oi.quantity || 1,
                  unit_price: Number(oi.unit_price || 0),
                }))
              );
            }
          }
        }
        const payments = await getOrderCreditPayments(targetId);
        if (active && payments.length > 0) {
          setRecordedPayments(payments);
          const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
          setPaymentsReceived(totalPaid);
        }
      } catch (err) {
        console.error("Error cargando detalles del pedido para factura:", err);
      } finally {
        if (active) setLoadingDetails(false);
      }
    }
    loadData(orderId);
    return () => {
      active = false;
    };
  }, [initialOrder, creditOrder]);

  // Cálculos dinámicos en tiempo real
  const subtotal = useMemo(() => {
    return items.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
  }, [items]);

  const total = useMemo(() => {
    return Math.max(0, subtotal - discount + deliveryCost);
  }, [subtotal, discount, deliveryCost]);

  const creditCalculations = useMemo(() => {
    const saldoCredito = Math.max(0, (total - initialPayment) * (1 + surchargePercent / 100));
    const n = Math.max(1, installmentsCount);
    const cuota = Math.ceil(saldoCredito / n / 100) * 100;
    const saldoPendiente = Math.max(0, saldoCredito - paymentsReceived);
    return {
      saldoCredito,
      cuota,
      saldoPendiente,
    };
  }, [total, initialPayment, surchargePercent, installmentsCount, paymentsReceived]);

  // Handlers para agregar / quitar ítems
  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        name: "Nuevo Perfume / Decant",
        size_ml: 10,
        quantity: 1,
        unit_price: 35000,
      },
    ]);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleItemChange = (id: string, field: keyof InvoiceItem, value: string | number) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        return { ...it, [field]: value };
      })
    );
  };

  // Descargar imagen PNG de alta resolución
  const handleDownloadImage = async () => {
    if (!ticketRef.current) return;
    setIsExporting(true);
    try {
      const dataUrl = await toPng(ticketRef.current, {
        quality: 0.98,
        pixelRatio: 2, // Nitidez Ultra HD (Retina)
        backgroundColor: "#f8f5ef",
        filter: (node) => {
          if (node instanceof HTMLElement) {
            if (node.classList.contains("ticket-x") || node.classList.contains("ticket-addi")) {
              return false;
            }
          }
          return true;
        },
      });

      const cleanCode = invoiceNumber.replace(/[^\w-]/g, "") || "SAAD";
      const link = document.createElement("a");
      link.download = `Recibo-${cleanCode}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error("Error al exportar la imagen del recibo:", err);
      alert("No se pudo generar la imagen. Intenta de nuevo o usa Imprimir / PDF.");
    } finally {
      setIsExporting(false);
    }
  };

  // Copiar imagen al portapapeles para pegar directo en WhatsApp Web
  const handleCopyImage = async () => {
    if (!ticketRef.current) return;
    if (!navigator.clipboard || !window.ClipboardItem) {
      alert("Tu navegador no soporta copiar imágenes directamente. Usa el botón 'Descargar Imagen'.");
      return;
    }
    setIsExporting(true);
    try {
      const blob = await toBlob(ticketRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: "#f8f5ef",
        filter: (node) => {
          if (node instanceof HTMLElement) {
            if (node.classList.contains("ticket-x") || node.classList.contains("ticket-addi")) {
              return false;
            }
          }
          return true;
        },
      });

      if (blob) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 3000);
      }
    } catch (err) {
      console.error("Error al copiar imagen:", err);
      alert("No se pudo copiar al portapapeles. Usa el botón 'Descargar Imagen'.");
    } finally {
      setIsExporting(false);
    }
  };

  // Enviar mensaje formateado a WhatsApp
  const handleShareWhatsApp = () => {
    const cleanPhone = customerPhone.replace(/\D/g, "");
    const targetPhone = cleanPhone.length === 10 ? `57${cleanPhone}` : cleanPhone;

    const itemsSummary = items
      .map((it) => `• ${it.name} (${it.size_ml} ml) ×${it.quantity}: ${formatCop(it.quantity * it.unit_price)}`)
      .join("\n");

    let message = "";
    if (mode === "contado") {
      message = `Hola ${customerName} ✨\n\nTe compartimos el recibo de tu pedido *#${invoiceNumber}* en *${storeName}*.\n\n📦 *Productos:* \n${itemsSummary}\n\n🚚 *Envío:* ${deliveryCost > 0 ? formatCop(deliveryCost) : "Gratis"}\n💰 *Total:* ${formatCop(total)}\n💳 *Estado:* ${paymentStatus === "Pagado" ? "Pagado con " + paymentMethod : "Pendiente de pago"}\n\n📍 *Estado entrega:* ${deliveryInfo}\n\n¡Muchas gracias por tu compra y confianza!`;
    } else {
      message = `Hola ${customerName} ✨\n\nTe compartimos el comprobante de tu pedido a crédito *#${invoiceNumber}* en *${storeName}*.\n\n📦 *Productos:* \n${itemsSummary}\n\n💰 *Total compra:* ${formatCop(total)}\n💵 *Total abonado:* ${formatCop(paymentsReceived)}\n⚠️ *Saldo pendiente:* *${formatCop(creditCalculations.saldoPendiente)}*\n📅 *Fecha límite:* ${dueDate}\n🗓️ *Cuotas:* ${installmentsCount} cuotas · Pago ${frequency.toLowerCase()}\n\n📍 *Estado entrega:* ${deliveryInfo}\n\n¡Gracias por tu confianza en Perfumes SAAD!`;
    }

    const url = targetPhone
      ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="order-invoice-overlay" onClick={onClose}>
      <div className="order-invoice-modal" onClick={(e) => e.stopPropagation()}>
        {/* Barra superior de controles */}
        <div className="order-invoice-bar">
          <div className="order-invoice-seg">
            <button
              type="button"
              className={mode === "contado" ? "is-active" : ""}
              onClick={() => setMode("contado")}
            >
              Contado
            </button>
            <button
              type="button"
              className={mode === "credito" ? "is-active" : ""}
              onClick={() => setMode("credito")}
            >
              Crédito
            </button>
          </div>

          <div className="order-invoice-bar-actions">
            <button
              type="button"
              className="order-invoice-btn"
              onClick={handlePrint}
              title="Imprimir o guardar en PDF"
            >
              <Printer size={15} /> Imprimir / PDF
            </button>
            <button
              type="button"
              className="order-invoice-close-btn"
              onClick={onClose}
              aria-label="Cerrar modal"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Cuerpo con Scroll */}
        <div className="order-invoice-body">
          <div className="order-invoice-wrap">
            {/* COLUMNA IZQUIERDA: RESUMEN Y ACCIONES */}
            <section className="order-invoice-card">
              <div className="order-invoice-ico">
                <Package size={26} />
              </div>
              <div className="lbl">
                {mode === "credito" ? "Saldo por cobrar" : "Total Factura"}
              </div>
              <div className="big">
                {mode === "credito"
                  ? formatCop(creditCalculations.saldoPendiente)
                  : formatCop(total)}
              </div>
              <div className="st">
                {mode === "credito"
                  ? `${installmentsCount} cuotas · Pago ${frequency.toLowerCase()}`
                  : `${paymentStatus === "Pagado" ? "Pagado con " + paymentMethod : "Pendiente de pago"} · ${deliveryInfo}`}
              </div>

              <div className="order-invoice-rows">
                <div className="order-invoice-rw">
                  <span>Factura n.º</span>
                  <b>{invoiceNumber}</b>
                </div>
                <div className="order-invoice-rw">
                  <span>Cliente</span>
                  <b>{customerName}</b>
                </div>
                {customerPhone && (
                  <div className="order-invoice-rw">
                    <span>WhatsApp</span>
                    <b>{customerPhone}</b>
                  </div>
                )}
                <div className="order-invoice-rw">
                  <span>Entrega</span>
                  <b>
                    <span
                      className={`order-invoice-badge ${
                        deliveryInfo.includes("Entregado")
                          ? "order-invoice-badge--delivered"
                          : "order-invoice-badge--pending"
                      }`}
                    >
                      {deliveryInfo}
                    </span>
                  </b>
                </div>

                {mode === "contado" ? (
                  <div className="order-invoice-rw">
                    <span>Método de pago</span>
                    <b>{paymentMethod}</b>
                  </div>
                ) : (
                  <>
                    <div className="order-invoice-rw">
                      <span>Total de la factura</span>
                      <b>{formatCop(total)}</b>
                    </div>
                    <div className="order-invoice-rw">
                      <span>Total abonado</span>
                      <b style={{ color: "#047857" }}>{formatCop(paymentsReceived)}</b>
                    </div>
                    <div className="order-invoice-rw">
                      <span>Valor por cuota</span>
                      <b>{formatCop(creditCalculations.cuota)}</b>
                    </div>
                    <div className="order-invoice-rw">
                      <span>Fecha límite</span>
                      <b style={{ color: "#c8102e" }}>{dueDate}</b>
                    </div>
                  </>
                )}
              </div>

              <div className="order-invoice-acts">
                <button
                  type="button"
                  className="order-invoice-btn order-invoice-btn--primary"
                  onClick={handleDownloadImage}
                  disabled={isExporting}
                >
                  <Download size={15} />
                  {isExporting ? "Generando..." : "Descargar Imagen"}
                </button>

                <button
                  type="button"
                  className="order-invoice-btn"
                  onClick={handleCopyImage}
                  disabled={isExporting}
                  title="Copiar imagen para pegar directamente en WhatsApp Web con Ctrl+V"
                >
                  {isCopied ? <Check size={15} color="#047857" /> : <Copy size={15} />}
                  {isCopied ? "¡Copiada!" : "Copiar Imagen"}
                </button>

                <button
                  type="button"
                  className="order-invoice-btn"
                  onClick={handleShareWhatsApp}
                  style={{ gridColumn: "span 2" }}
                >
                  <MessageCircle size={15} color="#25D366" /> Enviar por WhatsApp al cliente
                </button>
              </div>

              <div className="order-invoice-hint">
                💡 <b>Tip de venta:</b> Puedes hacer clic directamente en cualquier texto del ticket a la derecha para editar datos antes de descargar la imagen o enviarla.
              </div>
            </section>

            {/* COLUMNA DERECHA: EL TICKET DE LUJO */}
            <div className="ticket-wrapper">
              <section className="ticket" ref={ticketRef} id="ticket-export-area">
                <div className="ticket-header">
                  <img
                    src="/logo-saad-black.png"
                    alt="Perfumes SAAD"
                    className="ticket-logo-img"
                  />
                  <h2>¡Gracias por tu compra!</h2>
                  <p>Esperamos verte pronto.</p>
                </div>

                <div className="ticket-oi">
                  <div>
                    <b>Factura n.º</b>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setInvoiceNumber(e.currentTarget.textContent || invoiceNumber)}
                    >
                      {invoiceNumber}
                    </span>
                  </div>
                  <div>
                    <b>Cliente:</b>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setCustomerName(e.currentTarget.textContent || customerName)}
                    >
                      {customerName}
                    </span>
                  </div>
                  <div>
                    <b>Fecha:</b>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setIssueDate(e.currentTarget.textContent || issueDate)}
                    >
                      {issueDate}
                    </span>
                  </div>
                  <div>
                    <b>Entrega:</b>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setDeliveryInfo(e.currentTarget.textContent || deliveryInfo)}
                    >
                      {deliveryInfo}
                    </span>
                  </div>
                  <div>
                    <b>Asesor:</b>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setAdvisorName(e.currentTarget.textContent || advisorName)}
                    >
                      {advisorName}
                    </span>
                  </div>
                </div>

                <div className="ticket-cut" />

                {/* Lista de productos */}
                <div className="ticket-items">
                  {items.map((item) => (
                    <div className="ticket-it" key={item.id}>
                      <div className="ticket-l1">
                        <span
                          className="nm"
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            handleItemChange(item.id, "name", e.currentTarget.textContent || item.name)
                          }
                        >
                          {item.name}
                        </span>
                        <b className="lt">{formatCop(item.quantity * item.unit_price)}</b>
                      </div>
                      <div className="ticket-l2">
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            handleItemChange(item.id, "size_ml", e.currentTarget.textContent || item.size_ml)
                          }
                        >
                          {item.size_ml}
                        </span>{" "}
                        ml ·{" "}
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            handleItemChange(
                              item.id,
                              "quantity",
                              parseNumber(e.currentTarget.textContent || item.quantity) || 1
                            )
                          }
                        >
                          {item.quantity}
                        </span>{" "}
                        ×{" "}
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            handleItemChange(
                              item.id,
                              "unit_price",
                              parseNumber(e.currentTarget.textContent || item.unit_price)
                            )
                          }
                        >
                          {formatCop(item.unit_price)}
                        </span>{" "}
                        c/u
                        {items.length > 1 && (
                          <button
                            className="ticket-x"
                            type="button"
                            title="Quitar ítem"
                            onClick={() => handleRemoveItem(item.id)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <button className="ticket-addi" type="button" onClick={handleAddItem}>
                  <Plus size={13} /> Agregar producto
                </button>

                {/* Subtotales */}
                <div className="ticket-grp">
                  <div className="ticket-gr">
                    <span>Subtotal</span>
                    <span>{formatCop(subtotal)}</span>
                  </div>
                  <div className="ticket-gr">
                    <span>Descuento</span>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setDiscount(parseNumber(e.currentTarget.textContent || 0))}
                    >
                      {formatCop(discount)}
                    </span>
                  </div>
                  <div className="ticket-gr">
                    <span>Domicilio / Envío</span>
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      onBlur={(e) => setDeliveryCost(parseNumber(e.currentTarget.textContent || 0))}
                    >
                      {formatCop(deliveryCost)}
                    </span>
                  </div>
                </div>

                <div className="ticket-tt">
                  <span>Total</span>
                  <span>{formatCop(total)}</span>
                </div>

                <div className="ticket-pd">
                  <span>
                    <span style={{ color: "var(--inv-muted)", fontWeight: 400, marginRight: 6 }}>
                      Pago con:
                    </span>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                    >
                      <option value="Nequi">Nequi</option>
                      <option value="Efectivo">Efectivo</option>
                      <option value="Transferencia">Transferencia</option>
                      <option value="Daviplata">Daviplata</option>
                      <option value="Bancolombia">Bancolombia</option>
                      <option value="Tarjeta">Tarjeta</option>
                    </select>
                  </span>

                  {mode === "contado" && (
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value)}
                    >
                      <option value="Pagado">Pagado</option>
                      <option value="Pendiente">Pendiente</option>
                    </select>
                  )}
                </div>

                {/* Sección exclusiva de Crédito */}
                {mode === "credito" && (
                  <div>
                    <div className="ticket-cut" />
                    <div className="ticket-grp">
                      <div className="ticket-gr">
                        <span>Abono inicial</span>
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => setInitialPayment(parseNumber(e.currentTarget.textContent || 0))}
                        >
                          {formatCop(initialPayment)}
                        </span>
                      </div>
                      <div className="ticket-gr">
                        <span>Recargo (%)</span>
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            setSurchargePercent(parseFloat(e.currentTarget.textContent || "0") || 0)
                          }
                        >
                          {surchargePercent}
                        </span>
                      </div>
                      <div className="ticket-gr">
                        <span>Saldo a crédito</span>
                        <b>{formatCop(creditCalculations.saldoCredito)}</b>
                      </div>
                      <div className="ticket-gr">
                        <span>N.º de cuotas</span>
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) =>
                            setInstallmentsCount(Math.max(1, parseNumber(e.currentTarget.textContent || 2)))
                          }
                        >
                          {installmentsCount}
                        </span>
                      </div>
                      <div className="ticket-gr">
                        <span>Valor por cuota</span>
                        <b>{formatCop(creditCalculations.cuota)}</b>
                      </div>
                      <div className="ticket-gr">
                        <span>Frecuencia</span>
                        <select
                          value={frequency}
                          onChange={(e) => setFrequency(e.target.value)}
                        >
                          <option value="Semanal">Semanal</option>
                          <option value="Quincenal">Quincenal</option>
                          <option value="Mensual">Mensual</option>
                        </select>
                      </div>
                      <div className="ticket-gr">
                        <span>Fecha límite</span>
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => setDueDate(e.currentTarget.textContent || dueDate)}
                        >
                          {dueDate}
                        </span>
                      </div>
                      <div className="ticket-gr">
                        <span>Abonos recibidos</span>
                        <span
                          contentEditable
                          suppressContentEditableWarning
                          onBlur={(e) => setPaymentsReceived(parseNumber(e.currentTarget.textContent || 0))}
                        >
                          {formatCop(paymentsReceived)}
                        </span>
                      </div>
                    </div>

                    <div className="ticket-tt" style={{ fontSize: 19 }}>
                      <span>Saldo pendiente</span>
                      <span className="ticket-red">{formatCop(creditCalculations.saldoPendiente)}</span>
                    </div>

                    <div className="ticket-sig">
                      <div>Firma del cliente</div>
                      <div>Perfume Saad</div>
                    </div>
                  </div>
                )}

                <div className="ticket-cut" />

                <div className="ticket-promo">
                  ¿Quieres tu próximo perfume?
                  <small>Escríbenos al {whatsappNumber}</small>
                </div>

                <div className="ticket-brand">
                  <b>PERFUME SAAD</b>
                  <i>DISEÑADOR · ÁRABES · NICHO</i>
                  <u />
                </div>

                <div className="ticket-scal" />
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
