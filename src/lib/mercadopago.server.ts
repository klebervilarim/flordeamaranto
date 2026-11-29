import { documentDigits } from "./brazil-document";

const MP_API = "https://api.mercadopago.com";

function ensureToken() {
  const token = process.env["MERCADOPAGO_ACCESS_TOKEN"];
  if (!token) throw new Error("Pagamento indisponível no momento.");
  return token;
}

function ensurePublicKey() {
  const key = process.env["MERCADOPAGO_PUBLIC_KEY"];
  if (!key) throw new Error("Pagamento indisponível no momento.");
  return key;
}

export function docType(document: string) {
  return documentDigits(document).length > 11 ? "CNPJ" : "CPF";
}

function brazilPhoneParts(value: string) {
  let digits = value.replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    digits = digits.slice(2);
  }
  if (digits.length < 10) return null;
  return { area_code: digits.slice(0, 2), number: digits.slice(2) };
}

function splitName(name: string) {
  const parts = name.trim().split(/\s+/);
  return {
    first_name: parts[0] ?? "",
    last_name: parts.slice(1).join(" ") || (parts[0] ?? ""),
  };
}

export async function createCardToken(
  card: {
    number: string;
    exp: string;
    cvv: string;
    holder: string;
  },
  document: string,
) {
  const digits = card.exp.replace(/\D/g, "");
  const month = Number(digits.slice(0, 2));
  const yearRaw = digits.slice(2);
  const year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw);
  const res = await fetch(
    `${MP_API}/v1/card_tokens?public_key=${encodeURIComponent(ensurePublicKey())}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        card_number: card.number.replace(/\D/g, ""),
        security_code: card.cvv.replace(/\D/g, ""),
        expiration_month: month,
        expiration_year: year,
        cardholder: {
          name: card.holder,
          identification: { type: docType(document), number: document.replace(/\D/g, "") },
        },
      }),
    },
  );
  const json = (await res.json()) as { id?: string; message?: string };
  if (!res.ok || !json.id) {
    throw new Error("Não foi possível validar os dados do cartão.");
  }
  return json.id;
}

export async function detectPaymentMethod(cardNumber: string): Promise<string> {
  const bin = cardNumber.replace(/\D/g, "").slice(0, 6);
  const res = await fetch(
    `${MP_API}/v1/payment_methods/search?public_key=${encodeURIComponent(ensurePublicKey())}&bin=${bin}`,
  );
  const json = (await res.json()) as {
    results?: Array<{ id?: string; payment_type_id?: string }>;
  };
  const method = json.results?.find((r) => r.payment_type_id === "credit_card") ?? json.results?.[0];
  if (!res.ok || !method?.id) {
    throw new Error("Não foi possível identificar a bandeira do cartão.");
  }
  return method.id;
}

export type PreferenceResult = {
  id: string;
  init_point: string;
};

export async function createCheckoutPreference(input: {
  orderId: string;
  orderNumber: string;
  amount: number;
  items: { name: string; quantity: number; price: number }[];
  shippingPrice: number;
  payerEmail: string;
  payerName: string;
  payerDocument: string;
  payerPhone?: string | undefined;
  payerAddress?: { zip_code: string; street_name: string; street_number: string } | undefined;
  notificationUrl: string;
  successUrl: string;
  failureUrl: string;
  pendingUrl: string;
}): Promise<PreferenceResult> {
  const { first_name, last_name } = splitName(input.payerName);
  const phone = input.payerPhone ? brazilPhoneParts(input.payerPhone) : null;
  const items = [
    ...input.items.map((it) => ({
      title: it.name.slice(0, 250),
      quantity: it.quantity,
      unit_price: Number(it.price.toFixed(2)),
      currency_id: "BRL",
    })),
    ...(input.shippingPrice > 0
      ? [
          {
            title: "Frete",
            quantity: 1,
            unit_price: Number(input.shippingPrice.toFixed(2)),
            currency_id: "BRL",
          },
        ]
      : []),
  ];
  const preferenceTotal = Number(
    items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0).toFixed(2),
  );
  if (items.length === 0 || items.some((item) => item.quantity < 1 || item.unit_price <= 0)) {
    throw new Error("O pedido possui itens com valor inválido.");
  }
  if (preferenceTotal !== Number(input.amount.toFixed(2))) {
    throw new Error("O total do pedido não corresponde aos itens e ao frete.");
  }
  const res = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ensureToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      items,
      payer: {
        email: input.payerEmail,
        name: first_name,
        surname: last_name,
        identification: {
          type: docType(input.payerDocument),
          number: input.payerDocument.replace(/\D/g, ""),
        },
        ...(phone ? { phone } : {}),
        ...(input.payerAddress ? { address: input.payerAddress } : {}),
      },
      external_reference: input.orderId,
      statement_descriptor: "FLOR DE AMARANTO",
      notification_url: input.notificationUrl,
      back_urls: {
        success: input.successUrl,
        failure: input.failureUrl,
        pending: input.pendingUrl,
      },
      auto_return: "approved",
      metadata: { order_id: input.orderId },
    }),
  });
  const json = (await res.json()) as {
    id?: string;
    init_point?: string;
    message?: string;
    error?: string;
    cause?: Array<{ code?: string | number; description?: string }>;
  };
  if (!res.ok || !json.id || !json.init_point) {
    console.error("mercadopago preference error", {
      status: res.status,
      error: json.error,
      message: json.message,
      cause: json.cause,
    });
    throw new Error("Não foi possível iniciar o pagamento.");
  }
  return { id: json.id, init_point: json.init_point };
}

export type PaymentResult = {
  id: string;
  status: string;
  status_detail: string;
  pix?: {
    qr_code: string | null;
    qr_code_base64: string | null;
    ticket_url: string | null;
    expires_at: string | null;
  };
};

export async function createMercadoPagoPayment(input: {
  amount: number;
  description: string;
  externalReference: string;
  notificationUrl?: string | undefined;
  payer: { email: string; name: string; document: string };
  method: "pix" | "card";
  cardToken?: string | undefined;
  paymentMethodId?: string | undefined;
  issuerId?: string | undefined;
  installments?: number | undefined;
  metadata?: Record<string, unknown> | undefined;
}): Promise<PaymentResult> {
  const { first_name, last_name } = splitName(input.payer.name);
  const body: Record<string, unknown> = {
    transaction_amount: Number(input.amount.toFixed(2)),
    description: input.description,
    external_reference: input.externalReference,
    payer: {
      email: input.payer.email,
      first_name,
      last_name,
      identification: {
        type: docType(input.payer.document),
        number: input.payer.document.replace(/\D/g, ""),
      },
    },
    metadata: input.metadata ?? {},
  };
  if (input.notificationUrl) body["notification_url"] = input.notificationUrl;
  if (input.method === "pix") {
    body["payment_method_id"] = "pix";
  } else {
    body["token"] = input.cardToken;
    body["payment_method_id"] = input.paymentMethodId;
    if (input.issuerId) body["issuer_id"] = input.issuerId;
    body["installments"] = input.installments ?? 1;
  }

  const res = await fetch(`${MP_API}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ensureToken()}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    id?: number | string;
    status?: string;
    status_detail?: string;
    message?: string;
    point_of_interaction?: {
      transaction_data?: {
        qr_code?: string;
        qr_code_base64?: string;
        ticket_url?: string;
        expiration_date?: string;
      };
    };
    date_of_expiration?: string;
  };
  if (!res.ok || !json.id) {
    console.error("mercadopago payment error", res.status, json.message);
    throw new Error("Não foi possível processar o pagamento.");
  }
  const td = json.point_of_interaction?.transaction_data;
  return {
    id: String(json.id),
    status: json.status ?? "pending",
    status_detail: json.status_detail ?? "",
    ...(input.method === "pix"
      ? {
          pix: {
            qr_code: td?.qr_code ?? null,
            qr_code_base64: td?.qr_code_base64 ?? null,
            ticket_url: td?.ticket_url ?? null,
            expires_at: json.date_of_expiration ?? td?.expiration_date ?? null,
          },
        }
      : {}),
  };
}

export async function getMercadoPagoPayment(paymentId: string) {
  const res = await fetch(`${MP_API}/v1/payments/${paymentId}`, {
    headers: { Authorization: `Bearer ${ensureToken()}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as {
    id: number | string;
    status: string;
    status_detail?: string;
    transaction_amount?: number;
    external_reference?: string;
    metadata?: Record<string, unknown>;
  };
}
