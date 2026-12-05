import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PUBLIC_KEY = "sb_publishable_WwibCmCtYm2vdFQlAGWqQw_A00fxJ_S";
const ADMIN_GATEWAY = PROJECT_URL + "/functions/v1/admin-panel-gateway";
const BUCKET = "khial-order-files";
const ALLOWED_ORIGINS = new Set(["https://abbasali-code.github.io"]);
const STATUS_KEYS = ["submitted", "review", "designing", "customer_review", "revisions", "ready", "completed"];
const STATUS_LABELS: Record<string, string> = {
  submitted: "سفارش ثبت شده",
  review: "در انتظار بررسی",
  designing: "در حال طراحی",
  customer_review: "در انتظار تأیید مشتری",
  revisions: "در مرحله اصلاحات",
  ready: "آماده تحویل",
  completed: "تکمیل شده"
};
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function reply(body: unknown, status: number, origin: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...JSON_HEADERS,
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type",
      "Vary": "Origin"
    }
  });
}
function fail(message: string, status = 400) {
  return Object.assign(new Error(message), { status });
}
function headers() {
  return { apikey: SERVICE_KEY, Authorization: "Bearer " + SERVICE_KEY, "Content-Type": "application/json" };
}
function encodedPath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}
function safeFileName(name: string) {
  const clean = String(name || "file").normalize("NFKC").replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^\.+/, "").slice(-90);
  return clean || "file";
}
function safeStorageFileName(name: string) {
  const clean = String(name || "file")
    .normalize("NFKC")
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+/, "")
    .slice(-90);
  return clean || "file";
}
function randomHex(bytes: number) {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return [...value].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}
async function sha256(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map(x => x.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function db(path: string, method = "GET", body?: unknown) {
  const h: Record<string, string> = headers();
  if (method === "POST" || method === "PATCH") h.Prefer = "return=representation";
  const result = await fetch(PROJECT_URL + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const raw = await result.text();
  let parsed: any = null;
  if (raw.trim()) {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  }
  if (!result.ok) throw fail(parsed && (parsed.message || parsed.hint) || raw.slice(0, 400) || "Database request failed", result.status);
  return parsed;
}
async function signUpload(path: string) {
  const url = PROJECT_URL + "/storage/v1/object/upload/sign/" + BUCKET + "/" + encodedPath(path);
  const result = await fetch(url, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ upsert: false })
  });
  const raw = await result.text();
  let data: any = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  if (!result.ok || !data || !data.token) throw fail(data && data.message || "ساخت لینک امن آپلود انجام نشد.", result.status || 500);
  return {
    path,
    token: data.token,
    uploadUrl: url + "?token=" + encodeURIComponent(data.token),
    expiresIn: 7200
  };
}
async function signDownload(path: string, expiresIn = 300, forceDownload = false) {
  const url = PROJECT_URL + "/storage/v1/object/sign/" + BUCKET + "/" + encodedPath(path);
  const result = await fetch(url, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ expiresIn })
  });
  const raw = await result.text();
  let data: any = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  if (!result.ok) throw fail(data && data.message || "ساخت لینک امن دریافت فایل انجام نشد.", result.status || 500);
  const signed = data && (data.signedURL || data.signedUrl);
  if (!signed) throw fail("لینک دریافت فایل ساخته نشد.", 500);
  const fullUrl = signed.startsWith("http") ? signed : PROJECT_URL + "/storage/v1" + (signed.startsWith("/") ? signed : "/" + signed);
  return forceDownload ? fullUrl + (fullUrl.indexOf("?") >= 0 ? "&" : "?") + "download=1" : fullUrl;
}
async function getOrderByCode(code: string) {
  const safe = String(code || "").trim().toUpperCase();
  if (!/^KH-[A-F0-9]{16}$/.test(safe)) throw fail("کد پیگیری معتبر نیست.");
  const rows = await db("/rest/v1/design_orders?select=*&tracking_code=eq." + encodeURIComponent(safe) + "&limit=1");
  if (!rows || !rows.length) throw fail("سفارشی با این کد پیدا نشد.", 404);
  return rows[0];
}
async function customerOrder(input: any) {
  const order = await getOrderByCode(input.tracking_code);
  const secret = String(input.access_key || "");
  if (secret.length !== 64) throw fail("کلید دسترسی معتبر نیست.", 401);
  const expected = await sha256(secret);
  if (!constantTimeEqual(expected, order.access_key_hash)) throw fail("کلید دسترسی درست نیست.", 401);
  return order;
}
async function verifyAdmin(request: Request, origin: string) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw fail("برای مدیریت سفارش‌ها ابتدا وارد پنل مدیریت شو.", 401);
  const check = await fetch(ADMIN_GATEWAY, {
    method: "POST",
    headers: {
      apikey: PUBLIC_KEY,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Origin: origin
    },
    body: JSON.stringify({ action: "verify" })
  });
  if (!check.ok) throw fail("نشست مدیریت معتبر نیست؛ دوباره وارد پنل مدیریت شو.", 401);
}
async function getPricing() {
  const rows = await db("/rest/v1/design_order_settings?select=pricing&id=eq.true&limit=1");
  if (!rows || !rows.length) throw fail("فهرست قیمت‌ها هنوز تنظیم نشده است.", 503);
  return rows[0].pricing;
}
function calculateEstimate(payload: any, pricing: any) {
  const service = pricing && pricing.services && pricing.services[payload.service_type];
  const complexity = pricing && pricing.complexity && pricing.complexity[payload.complexity];
  if (!service || !complexity) throw fail("نوع خدمات یا میزان پیچیدگی معتبر نیست.");
  const count = Math.max(1, Math.min(10, Number(payload.concepts) || 1));
  const extras = Array.isArray(payload.extras) ? [...new Set(payload.extras.map(String))] : [];
  let total = Number(service.base) + (count - 1) * Number(pricing.extraConceptPrice || 0);
  for (const id of extras) {
    const item = pricing.extras && pricing.extras[id];
    if (!item) throw fail("یکی از امکانات اضافی انتخاب‌شده معتبر نیست.");
    total += Number(item.price || 0);
  }
  total = Math.round(total * Number(complexity.multiplier || 1));
  return { min: Math.round(total * 0.9), max: Math.round(total * 1.1) };
}
async function insertMessage(orderId: string, role: string, label: string, body: string, attachments: any[] = []) {
  const rows = await db("/rest/v1/design_order_messages", "POST", [{
    order_id: orderId,
    sender_role: role,
    sender_label: label,
    body: String(body || "").slice(0, 5000),
    attachments
  }]);
  return rows && rows[0] || null;
}
async function ensureFile(path: string) {
  await signDownload(path, 60);
}
async function readMessages(order: any, adminView = false) {
  const rows = await db("/rest/v1/design_order_messages?select=id,sender_role,sender_label,body,attachments,created_at&order_id=eq." + order.id + "&order=created_at.asc&limit=150");
  const output = [];
  for (const row of rows || []) {
    const attachments = [];
    for (const file of (Array.isArray(row.attachments) ? row.attachments : [])) {
      const filePath = String(file.path || "");
      const isDelivery = filePath.startsWith("orders/" + order.id + "/delivery/");
      if (isDelivery && !adminView && !(order.payment_confirmed && order.delivery_unlocked)) {
        attachments.push({ name: file.name || "فایل نهایی", mime: file.mime || "", size: file.size || 0, locked: true, is_delivery: true, url: "" });
        continue;
      }
      let url = "";
      try { url = await signDownload(filePath, 240, isDelivery); } catch {}
      attachments.push({ name: file.name || "فایل پیوست", mime: file.mime || "", size: file.size || 0, locked: false, is_delivery: isDelivery, url });
    }
    output.push({
      id: row.id,
      sender_role: row.sender_role,
      sender_label: row.sender_label,
      body: row.body,
      attachments,
      created_at: row.created_at
    });
  }
  return output;
}
async function publicAction(action: string, input: any) {
  if (action === "prices") return { pricing: await getPricing() };

  if (action === "estimate") {
    const pricing = await getPricing();
    const value = calculateEstimate(input, pricing);
    return { estimate_min: value.min, estimate_max: value.max, currency: pricing.currency || "تومان" };
  }

  if (action === "submit") {
    const name = String(input.customer_name || "").trim();
    const contact = String(input.contact || "").trim();
    const brand = String(input.brand_name || "").trim();
    const idea = String(input.idea || "").trim();
    const service = String(input.service_type || "");
    const complexity = String(input.complexity || "medium");
    const deadline = Number(input.deadline_days);
    const concepts = Number(input.concepts);
    if (name.length < 3 || name.length > 120) throw fail("نام و نام خانوادگی را کامل وارد کن.");
    if (contact.length < 3 || contact.length > 160) throw fail("راه ارتباطی معتبر وارد کن.");
    if (brand.length < 2 || brand.length > 120) throw fail("نام برند یا کسب‌وکار را وارد کن.");
    if (idea.length < 20 || idea.length > 5000) throw fail("توضیحات ایده باید حداقل ۲۰ و حداکثر ۵۰۰۰ نویسه باشد.");
    if (!Number.isInteger(deadline) || deadline < 1 || deadline > 365) throw fail("زمان تحویل باید بین ۱ تا ۳۶۵ روز باشد.");
    if (!["simple", "medium", "complex"].includes(complexity)) throw fail("پیچیدگی سفارش معتبر نیست.");
    if (!Number.isInteger(concepts) || concepts < 1 || concepts > 10) throw fail("تعداد طرح‌ها باید بین ۱ تا ۱۰ باشد.");
    const pricing = await getPricing();
    const amount = calculateEstimate({ ...input, service_type: service, complexity, concepts }, pricing);
    const serviceKeys = Object.keys(pricing.services || {});
    if (serviceKeys.indexOf(service) < 0) throw fail("نوع خدمت انتخاب‌شده معتبر نیست.");
    const recent = await db("/rest/v1/design_orders?select=id&contact=eq." + encodeURIComponent(contact) + "&created_at=gte." + encodeURIComponent(new Date(Date.now() - 86400000).toISOString()));
    if ((recent || []).length >= 5) throw fail("برای این راه ارتباطی امروز بیش از حد سفارش ثبت شده است. لطفاً بعداً دوباره تلاش کن.", 429);
    const tracking = "KH-" + randomHex(8);
    const accessKey = randomHex(32).toLowerCase();
    const extras = Array.isArray(input.extras) ? [...new Set(input.extras.map(String))] : [];
    const created = await db("/rest/v1/design_orders", "POST", [{
      tracking_code: tracking,
      access_key_hash: await sha256(accessKey),
      customer_name: name,
      contact,
      service_type: service,
      brand_name: brand,
      idea,
      preferred_style: String(input.preferred_style || "").slice(0, 120),
      suggested_colors: String(input.suggested_colors || "").slice(0, 180),
      budget: String(input.budget || "").slice(0, 120),
      deadline_days: deadline,
      complexity,
      concepts,
      extras,
      estimate_min: amount.min,
      estimate_max: amount.max,
      status: "submitted"
    }]);
    const order = created && created[0];
    if (!order || !order.id) throw fail("ثبت سفارش انجام نشد.", 500);
    await db("/rest/v1/design_order_status_events", "POST", [{
      order_id: order.id, status: "submitted", note: "سفارش با موفقیت ثبت شد."
    }]);
    await insertMessage(order.id, "system", "خیال هنر", "سفارش شما ثبت شد. ادامه‌ی گفتگو، ارسال فایل‌ها و پیگیری از همین صفحه انجام می‌شود.");
    return {
      tracking_code: tracking,
      access_key: accessKey,
      order_id: order.id,
      estimate_min: amount.min,
      estimate_max: amount.max,
      currency: pricing.currency || "تومان"
    };
  }

  if (action === "track") {
    const order = await getOrderByCode(input.tracking_code);
    const events = await db("/rest/v1/design_order_status_events?select=status,note,created_at&order_id=eq." + order.id + "&order=created_at.asc");
    return {
      tracking_code: order.tracking_code,
      customer_name: order.customer_name,
      service_type: order.service_type,
      brand_name: order.brand_name,
      status: order.status,
      status_label: STATUS_LABELS[order.status] || STATUS_LABELS.submitted,
      status_events: events || [],
      estimate_min: order.estimate_min,
      estimate_max: order.estimate_max,
      final_price: order.final_price,
      deadline_days: order.deadline_days,
      payment_confirmed: order.payment_confirmed,
      delivery_unlocked: order.delivery_unlocked,
      created_at: order.created_at,
      updated_at: order.updated_at
    };
  }

  if (action === "upload_url") {
    const order = await customerOrder(input);
    const kind = String(input.kind || "chat");
    if (["reference", "chat", "receipt"].indexOf(kind) < 0) throw fail("نوع فایل معتبر نیست.");
    const size = Number(input.size || 0);
    if (!Number.isFinite(size) || size <= 0 || size > 40 * 1024 * 1024) throw fail("حجم فایل باید کمتر از ۴۰ مگابایت باشد.");
    const fileName = safeStorageFileName(input.name);
    const path = "orders/" + order.id + "/customer/" + kind + "/" + crypto.randomUUID() + "-" + fileName;
    return await signUpload(path);
  }

  if (action === "send_message") {
    const order = await customerOrder(input);
    const body = String(input.body || "").trim();
    const files = Array.isArray(input.attachments) ? input.attachments.slice(0, 8) : [];
    if ((!body && !files.length) || body.length > 5000) throw fail("متن پیام یا فایل پیوست را وارد کن.");
    for (const file of files) {
      const filePath = String(file.path || "");
      if (!filePath.startsWith("orders/" + order.id + "/customer/")) throw fail("یکی از فایل‌های پیوست به این سفارش تعلق ندارد.");
      if (Number(file.size || 0) > 40 * 1024 * 1024) throw fail("حجم یکی از فایل‌ها بیش از حد مجاز است.");
      await ensureFile(filePath);
    }
    await insertMessage(order.id, "customer", order.customer_name, body, files.map((file: any) => ({
      path: String(file.path),
      name: safeFileName(file.name),
      mime: String(file.mime || ""),
      size: Number(file.size || 0)
    })));
    return { ok: true };
  }

  if (action === "messages") {
    const order = await customerOrder(input);
    return { messages: await readMessages(order, false) };
  }

  if (action === "submit_receipt") {
    const order = await customerOrder(input);
    const path = String(input.path || "");
    if (!path.startsWith("orders/" + order.id + "/customer/receipt/")) throw fail("فایل رسید متعلق به این سفارش نیست.");
    await ensureFile(path);
    await db("/rest/v1/design_orders?id=eq." + order.id, "PATCH", {
      payment_receipt_path: path,
      updated_at: new Date().toISOString()
    });
    await insertMessage(order.id, "customer", order.customer_name, "رسید پرداخت ارسال شد و برای بررسی مدیریت در صف قرار گرفت.", [{
      path,
      name: safeFileName(input.name || "رسید پرداخت"),
      mime: String(input.mime || ""),
      size: Number(input.size || 0)
    }]);
    return { ok: true, payment_confirmed: false, message: "رسید ارسال شد؛ پس از تأیید مدیریت، دریافت فایل نهایی فعال می‌شود." };
  }

  if (action === "download_delivery") {
    const order = await customerOrder(input);
    if (!order.delivery_unlocked || !order.payment_confirmed) throw fail("دریافت فایل نهایی پس از تأیید رسید پرداخت توسط مدیریت فعال می‌شود.", 403);
    const path = String(input.path || "");
    const paths = Array.isArray(order.delivery_paths) ? order.delivery_paths : [];
    if (paths.indexOf(path) < 0 || !path.startsWith("orders/" + order.id + "/delivery/")) throw fail("این فایل برای سفارش شما ثبت نشده است.", 403);
    return { url: await signDownload(path, 300, true) };
  }

  throw fail("عملیات شناخته‌شده نیست.", 404);
}
async function adminAction(action: string, input: any, origin: string, request: Request) {
  await verifyAdmin(request, origin);

  if (action === "admin_list") {
    const rows = await db("/rest/v1/design_orders?select=id,tracking_code,customer_name,contact,service_type,brand_name,status,estimate_min,estimate_max,final_price,payment_receipt_path,payment_confirmed,delivery_unlocked,created_at,updated_at&order=created_at.desc&limit=150");
    return { orders: rows || [] };
  }

  if (action === "admin_detail") {
    const id = String(input.order_id || "");
    const rows = await db("/rest/v1/design_orders?select=*&id=eq." + encodeURIComponent(id) + "&limit=1");
    if (!rows || !rows.length) throw fail("سفارش پیدا نشد.", 404);
    const order = rows[0];
    const messages = await readMessages(order, true);
    let receipt_url = "";
    if (order.payment_receipt_path) {
      try { receipt_url = await signDownload(order.payment_receipt_path, 300, true); } catch {}
    }
    const delivery = [];
    for (const path of (Array.isArray(order.delivery_paths) ? order.delivery_paths : [])) {
      let url = "";
      try { url = await signDownload(path, 300, true); } catch {}
      delivery.push({ path, name: path.split("/").pop(), url });
    }
    return { order: { ...order, receipt_url }, messages, delivery };
  }

  if (action === "admin_update") {
    const id = String(input.order_id || "");
    const rows = await db("/rest/v1/design_orders?select=id,status&id=eq." + encodeURIComponent(id) + "&limit=1");
    if (!rows || !rows.length) throw fail("سفارش پیدا نشد.", 404);
    const previous = rows[0].status;
    const next = String(input.status || previous);
    if (STATUS_KEYS.indexOf(next) < 0) throw fail("وضعیت انتخاب‌شده معتبر نیست.");
    const patch: any = { status: next, updated_at: new Date().toISOString() };
    if (Object.prototype.hasOwnProperty.call(input, "final_price")) {
      const price = input.final_price === "" || input.final_price === null ? null : Number(input.final_price);
      if (price !== null && (!Number.isFinite(price) || price < 0 || price > 100000000000)) throw fail("قیمت نهایی معتبر نیست.");
      patch.final_price = price;
    }
    await db("/rest/v1/design_orders?id=eq." + encodeURIComponent(id), "PATCH", patch);
    if (next !== previous) {
      await db("/rest/v1/design_order_status_events", "POST", [{
        order_id: id, status: next, note: String(input.note || STATUS_LABELS[next]).slice(0, 500)
      }]);
      await insertMessage(id, "system", "به‌روزرسانی سفارش", "وضعیت سفارش به «" + STATUS_LABELS[next] + "» تغییر کرد.");
    }
    if (input.note && String(input.note).trim()) await insertMessage(id, "admin", "مدیریت خیال هنر", String(input.note).trim());
    return { ok: true };
  }

  if (action === "admin_reply") {
    const id = String(input.order_id || "");
    const body = String(input.body || "").trim();
    if (!body || body.length > 5000) throw fail("متن پاسخ را وارد کن.");
    await insertMessage(id, "admin", "مدیریت خیال هنر", body);
    await db("/rest/v1/design_orders?id=eq." + encodeURIComponent(id), "PATCH", { updated_at: new Date().toISOString() });
    return { ok: true };
  }

  if (action === "admin_confirm_payment") {
    const id = String(input.order_id || "");
    const rows = await db("/rest/v1/design_orders?select=id,payment_receipt_path&id=eq." + encodeURIComponent(id) + "&limit=1");
    if (!rows || !rows.length) throw fail("سفارش پیدا نشد.", 404);
    if (!rows[0].payment_receipt_path) throw fail("مشتری هنوز رسید پرداختی ارسال نکرده است.");
    await ensureFile(rows[0].payment_receipt_path);
    await db("/rest/v1/design_orders?id=eq." + encodeURIComponent(id), "PATCH", {
      payment_confirmed: true,
      delivery_unlocked: true,
      updated_at: new Date().toISOString()
    });
    await insertMessage(id, "system", "خیال هنر", "رسید پرداخت شما تأیید شد. فایل‌های نهایی از بخش تحویل قابل دریافت هستند.");
    return { ok: true };
  }

  if (action === "admin_upload_url") {
    const id = String(input.order_id || "");
    const rows = await db("/rest/v1/design_orders?select=id&id=eq." + encodeURIComponent(id) + "&limit=1");
    if (!rows || !rows.length) throw fail("سفارش پیدا نشد.", 404);
    const size = Number(input.size || 0);
    if (!Number.isFinite(size) || size <= 0 || size > 40 * 1024 * 1024) throw fail("حجم فایل باید کمتر از ۴۰ مگابایت باشد.");
    const path = "orders/" + id + "/delivery/" + crypto.randomUUID() + "-" + safeStorageFileName(input.name);
    return await signUpload(path);
  }

  if (action === "admin_attach_delivery") {
    const id = String(input.order_id || "");
    const path = String(input.path || "");
    if (!path.startsWith("orders/" + id + "/delivery/")) throw fail("مسیر فایل تحویل معتبر نیست.");
    await ensureFile(path);
    const rows = await db("/rest/v1/design_orders?select=delivery_paths&id=eq." + encodeURIComponent(id) + "&limit=1");
    if (!rows || !rows.length) throw fail("سفارش پیدا نشد.", 404);
    const paths = Array.isArray(rows[0].delivery_paths) ? rows[0].delivery_paths : [];
    if (paths.indexOf(path) < 0) paths.push(path);
    await db("/rest/v1/design_orders?id=eq." + encodeURIComponent(id), "PATCH", {
      delivery_paths: paths,
      updated_at: new Date().toISOString()
    });
    await insertMessage(id, "system", "خیال هنر", "فایل نهایی پروژه بارگذاری شد. دریافت آن پس از تأیید رسید پرداخت فعال می‌شود.", [{
      path, name: safeFileName(input.name), mime: String(input.mime || ""), size: Number(input.size || 0)
    }]);
    return { ok: true };
  }

  if (action === "admin_save_prices") {
    const pricing = input.pricing;
    if (!pricing || typeof pricing !== "object" || !pricing.services || !pricing.complexity || !pricing.extras) {
      throw fail("ساختار قیمت‌ها معتبر نیست.");
    }
    const allowedServices = ["logo", "logotype", "typography", "brand_identity", "poster", "social", "other"];
    if (allowedServices.some(key => !pricing.services[key]) ||
        Object.keys(pricing.services).some(key => allowedServices.indexOf(key) < 0)) {
      throw fail("فهرست خدمات باید شامل همه خدمات تعریف‌شده باشد.");
    }
    for (const key of allowedServices) {
      const item = pricing.services[key];
      if (!item || !Number.isFinite(Number(item.base)) || Number(item.base) < 0 || Number(item.base) > 1000000000) {
        throw fail("یکی از قیمت‌های پایه معتبر نیست.");
      }
      item.base = Math.round(Number(item.base));
      item.label = String(item.label || key).slice(0, 80);
    }
    for (const key of Object.keys(pricing.extras)) {
      const item = pricing.extras[key];
      if (!item || !Number.isFinite(Number(item.price)) || Number(item.price) < 0 || Number(item.price) > 1000000000) {
        throw fail("یکی از قیمت‌های امکانات اضافی معتبر نیست.");
      }
      item.price = Math.round(Number(item.price));
      item.label = String(item.label || key).slice(0, 80);
    }
    for (const key of ["simple", "medium", "complex"]) {
      const item = pricing.complexity[key];
      if (!item || !Number.isFinite(Number(item.multiplier)) || Number(item.multiplier) < 0.1 || Number(item.multiplier) > 5) {
        throw fail("ضریب پیچیدگی باید بین ۰٫۱ تا ۵ باشد.");
      }
      item.multiplier = Number(item.multiplier);
      item.label = String(item.label || key).slice(0, 40);
    }
    const extraConceptPrice = Number(pricing.extraConceptPrice || 0);
    if (!Number.isFinite(extraConceptPrice) || extraConceptPrice < 0 || extraConceptPrice > 1000000000) {
      throw fail("هزینه طرح اضافه معتبر نیست.");
    }
    pricing.extraConceptPrice = Math.round(extraConceptPrice);
    pricing.currency = "تومان";
    await db("/rest/v1/design_order_settings?id=eq.true", "PATCH", { pricing, updated_at: new Date().toISOString() });
    return { ok: true };
  }

  throw fail("عملیات مدیریت شناخته‌شده نیست.", 404);
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") || "";
  if (request.method === "OPTIONS") {
    if (!ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        ...JSON_HEADERS,
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type",
        "Vary": "Origin"
      }
    });
  }
  if (!ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403, origin);
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (!PROJECT_URL || !SERVICE_KEY) return reply({ error: "Server is not configured." }, 503, origin);

  try {
    const raw = await request.text();
    if (raw.length > 128000) throw fail("درخواست بیش از حد مجاز است.", 413);
    const input = JSON.parse(raw || "{}");
    const action = String(input.action || "");
    let result: any;
    if (action.startsWith("admin_")) result = await adminAction(action, input, origin, request);
    else result = await publicAction(action, input);
    return reply({ data: result }, 200, origin);
  } catch (error) {
    const status = Number((error as any).status) || 500;
    const message = error instanceof Error ? error.message : "عملیات انجام نشد.";
    return reply({ error: message }, status, origin);
  }
});
