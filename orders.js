(() => {
"use strict";

const SB_URL = "https://hbxgwuvfvwsvjzxdcqwo.supabase.co";
const SB_KEY = "sb_publishable_WwibCmCtYm2vdFQlAGWqQw_A00fxJ_S";
const API_URL = SB_URL + "/functions/v1/design-orders";
const STATUSES = [
  ["submitted", "سفارش ثبت شده"],
  ["review", "در انتظار بررسی"],
  ["designing", "در حال طراحی"],
  ["customer_review", "در انتظار تأیید مشتری"],
  ["revisions", "در مرحله اصلاحات"],
  ["ready", "آماده تحویل"],
  ["completed", "تکمیل شده"]
];
const $ = id => document.getElementById(id);
const formatMoney = value => new Intl.NumberFormat("fa-IR").format(Math.round(Number(value) || 0));
const formatDate = value => {
  if (!value) return "—";
  try { return new Date(value).toLocaleString("fa-IR", { dateStyle: "medium", timeStyle: "short" }); }
  catch { return ""; }
};
const serviceFallback = [
  { id: "logo", label: "طراحی لوگو" },
  { id: "logotype", label: "طراحی لوگوتایپ" },
  { id: "typography", label: "تایپوگرافی" },
  { id: "brand_identity", label: "هویت بصری" },
  { id: "poster", label: "پوستر و تبلیغات" },
  { id: "social", label: "قالب شبکه‌های اجتماعی" },
  { id: "other", label: "سایر خدمات طراحی" }
];
const complexityLabels = { simple: "ساده", medium: "متوسط", complex: "پیچیده" };
const state = {
  pricing: null,
  activeOrder: null,
  messages: [],
  adminOrderId: null,
  adminOrders: [],
  adminPricing: null,
  pollId: null,
  referenceFiles: [],
  chatFiles: [],
  receiptFile: null
};

function toast(message) {
  const box = $("toast");
  box.textContent = message;
  box.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove("show"), 3600);
}
function notice(id, message, error) {
  const box = $(id);
  if (!box) return;
  box.textContent = message || "";
  box.hidden = !message;
  box.classList.toggle("error", !!error);
}
async function api(action, payload, admin) {
  const headers = { "Content-Type": "application/json", apikey: SB_KEY };
  if (admin) {
    const token = sessionStorage.getItem("khial_admin_access") || "";
    if (!token) throw new Error("ابتدا وارد پنل مدیریت سایت شو.");
    headers.Authorization = "Bearer " + token;
  }
  const response = await fetch(API_URL, { method: "POST", headers, body: JSON.stringify(Object.assign({ action }, payload || {})) });
  let result = null;
  try { result = await response.json(); } catch {}
  if (!response.ok) throw new Error(result && result.error || "ارتباط با سرور برقرار نشد.");
  return result && result.data;
}
function create(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}
function safeFileName(file) {
  return String(file && file.name || "file").replace(/[\/\\]/g, "_").slice(0, 100);
}
function uploadFile(file, url) {
  return fetch(url, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream", "x-upsert": "false" },
    body: file
  }).then(async response => {
    if (!response.ok) {
      const raw = await response.text();
      throw new Error(raw || "ارسال فایل انجام نشد.");
    }
    return true;
  });
}
async function uploadCustomerFile(file, kind) {
  const order = state.activeOrder;
  if (!order) throw new Error("ابتدا وارد فضای پروژه شو.");
  const signed = await api("upload_url", {
    tracking_code: order.tracking_code,
    access_key: order.access_key,
    kind,
    name: safeFileName(file),
    size: file.size
  });
  await uploadFile(file, signed.uploadUrl);
  return {
    path: signed.path,
    name: safeFileName(file),
    mime: file.type || "application/octet-stream",
    size: file.size
  };
}
async function uploadAdminFile(file, orderId) {
  const signed = await api("admin_upload_url", {
    order_id: orderId,
    name: safeFileName(file),
    size: file.size
  }, true);
  await uploadFile(file, signed.uploadUrl);
  return {
    path: signed.path,
    name: safeFileName(file),
    mime: file.type || "application/octet-stream",
    size: file.size
  };
}
function isAdmin() {
  return !!sessionStorage.getItem("khial_admin_access");
}
function copyText(value) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(value).then(() => toast("کپی شد.")).catch(() => toast("کپی خودکار ممکن نشد؛ متن را انتخاب و کپی کن."));
  } else {
    toast("کپی خودکار در این مرورگر در دسترس نیست.");
  }
}

async function loadPricing() {
  try {
    const result = await api("prices", {});
    state.pricing = result.pricing;
    renderServiceOptions();
    renderExtras();
    updateEstimate();
  } catch (error) {
    $("estimateService").textContent = "تعرفه در دسترس نیست";
    notice("formNotice", error.message, true);
  }
}
function renderServiceOptions() {
  const select = $("serviceType");
  const current = select.value || "logo";
  select.innerHTML = "";
  const services = state.pricing && state.pricing.services || {};
  const entries = Object.keys(services).length
    ? Object.keys(services).map(id => ({ id, label: services[id].label || id }))
    : serviceFallback;
  entries.forEach(item => {
    const option = create("option", "", item.label);
    option.value = item.id;
    select.appendChild(option);
  });
  if (entries.some(item => item.id === current)) select.value = current;
}
function renderExtras() {
  const box = $("extraChoices");
  box.innerHTML = "";
  const extras = state.pricing && state.pricing.extras || {};
  Object.keys(extras).forEach(id => {
    const label = create("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "extras";
    input.value = id;
    input.addEventListener("change", updateEstimate);
    label.append(input, document.createTextNode(extras[id].label || id));
    box.appendChild(label);
  });
}
function selectedFormValues() {
  const form = $("orderForm");
  const data = new FormData(form);
  return {
    service_type: data.get("service_type") || "logo",
    complexity: data.get("complexity") || "medium",
    concepts: Number(data.get("concepts") || 1),
    extras: data.getAll("extras").map(String)
  };
}
function localEstimate(values) {
  const pricing = state.pricing;
  if (!pricing) return null;
  const service = pricing.services && pricing.services[values.service_type];
  const complexity = pricing.complexity && pricing.complexity[values.complexity];
  if (!service || !complexity) return null;
  let amount = Number(service.base) || 0;
  amount += Math.max(0, values.concepts - 1) * (Number(pricing.extraConceptPrice) || 0);
  values.extras.forEach(id => {
    amount += Number(pricing.extras && pricing.extras[id] && pricing.extras[id].price) || 0;
  });
  amount = Math.round(amount * Number(complexity.multiplier || 1));
  return { min: Math.round(amount * .9), max: Math.round(amount * 1.1) };
}
function updateEstimate() {
  const values = selectedFormValues();
  const amount = localEstimate(values);
  const service = state.pricing && state.pricing.services && state.pricing.services[values.service_type];
  $("estimateMin").textContent = amount ? formatMoney(amount.min) : "—";
  $("estimateMax").textContent = amount ? formatMoney(amount.max) : "—";
  $("estimateService").textContent = service && service.label || "—";
  $("estimateConcepts").textContent = formatMoney(values.concepts) + " طرح";
  $("estimateComplexity").textContent = complexityLabels[values.complexity] || "—";
  document.querySelectorAll(".choice-card").forEach(card => {
    const input = card.querySelector("input");
    card.classList.toggle("selected", !!input && input.checked);
  });
}
function showOrderReceipt(result) {
  const box = $("formNotice");
  box.innerHTML = "";
  box.hidden = false;
  box.classList.remove("error");
  const title = create("b", "", "سفارش با موفقیت ثبت شد.");
  const text = create("p", "", "این اطلاعات را ذخیره کن؛ کلید خصوصی برای ورود به گفتگو لازم است.");
  const code = create("div", "credential-line");
  const codeLabel = create("span", "", "کد پیگیری");
  const codeValue = create("b", "", result.tracking_code);
  code.append(codeLabel, codeValue);
  const key = create("div", "credential-line");
  const keyLabel = create("span", "", "کلید خصوصی");
  const keyValue = create("b", "", result.access_key);
  keyValue.dir = "ltr";
  key.append(keyLabel, keyValue);
  const copy = create("button", "text-button", "کپی کد و کلید");
  copy.type = "button";
  copy.addEventListener("click", () => copyText(result.tracking_code + "\n" + result.access_key));
  const price = create("p", "", "تخمین اولیه: " + formatMoney(result.estimate_min) + " تا " + formatMoney(result.estimate_max) + " تومان · قیمت نهایی پس از بررسی مدیر اعلام می‌شود.");
  box.append(title, text, code, key, copy, price);
}
function getStoredOrder() {
  try {
    const value = JSON.parse(sessionStorage.getItem("khial_order_access") || "null");
    return value && value.tracking_code && value.access_key ? value : null;
  } catch { return null; }
}
function saveOrder(order) {
  state.activeOrder = order;
  sessionStorage.setItem("khial_order_access", JSON.stringify(order));
  $("accessCode").value = order.tracking_code;
  $("accessKey").value = order.access_key;
}
async function handleSubmit(event) {
  event.preventDefault();
  notice("formNotice", "");
  const button = $("submitOrder");
  button.disabled = true;
  const data = new FormData($("orderForm"));
  const payload = {
    customer_name: data.get("customer_name"),
    contact: data.get("contact"),
    service_type: data.get("service_type"),
    brand_name: data.get("brand_name"),
    idea: data.get("idea"),
    preferred_style: data.get("preferred_style"),
    suggested_colors: data.get("suggested_colors"),
    budget: data.get("budget"),
    deadline_days: Number(data.get("deadline_days")),
    complexity: data.get("complexity"),
    concepts: Number(data.get("concepts")),
    extras: data.getAll("extras").map(String)
  };
  let result;
  try {
    result = await api("submit", payload);
  } catch (error) {
    notice("formNotice", error.message, true);
    toast(error.message);
    button.disabled = false;
    return;
  }
  saveOrder({ tracking_code: result.tracking_code, access_key: result.access_key });
  showOrderReceipt(result);
  $("workspaceCode").textContent = result.tracking_code;
  const files = state.referenceFiles.slice(0, 8);
  $("orderForm").reset();
  state.referenceFiles = [];
  $("referenceFiles").value = "";
  renderReferenceFiles();
  updateEstimate();
  button.disabled = false;

  if (files.length) {
    try {
      const attachments = [];
      for (const file of files) attachments.push(await uploadCustomerFile(file, "reference"));
      await api("send_message", {
        tracking_code: result.tracking_code,
        access_key: result.access_key,
        body: "فایل‌های مرجع سفارش پیوست شدند.",
        attachments
      });
    } catch (error) {
      const warning = create("p", "muted", "سفارش ثبت شده است، اما بارگذاری بعضی فایل‌های مرجع انجام نشد. آن‌ها را می‌توانی از بخش گفتگو دوباره ارسال کنی. " + error.message);
      $("formNotice").appendChild(warning);
    }
  }
  try {
    await enterWorkspace(false);
    toast("سفارش ثبت شد و فضای اختصاصی پروژه ایجاد شد.");
    location.hash = "#workspace";
  } catch (error) {
    notice("accessNotice", "سفارش ثبت شده است. کد و کلید خصوصی بالا را نگه دار و از بخش گفتگو دوباره وارد شو. " + error.message, true);
  }
}
function renderReferenceFiles() {
  const box = $("referenceList");
  box.innerHTML = "";
  state.referenceFiles.forEach(file => box.appendChild(create("span", "selected-file", file.name + " · " + formatMoney(file.size / 1024) + " KB")));
}

async function handleTrack(event) {
  event.preventDefault();
  notice("trackNotice", "");
  const button = $("trackForm").querySelector("button");
  button.disabled = true;
  try {
    const code = $("trackCode").value.trim().toUpperCase();
    const result = await api("track", { tracking_code: code });
    renderTrackResult(result);
  } catch (error) {
    $("trackResult").hidden = true;
    notice("trackNotice", error.message, true);
  } finally {
    button.disabled = false;
  }
}
function renderTimeline(target, status, events, compact) {
  target.innerHTML = "";
  const currentIndex = Math.max(0, STATUSES.findIndex(item => item[0] === status));
  const eventByStatus = {};
  (events || []).forEach(event => {
    if (event.status) eventByStatus[event.status] = event;
  });
  STATUSES.forEach((item, index) => {
    const row = create("div", "timeline-item" + (index < currentIndex ? " done" : index === currentIndex ? " current" : ""));
    row.appendChild(create("span", "timeline-dot"));
    const label = create("b", "", item[1]);
    row.appendChild(label);
    const event = eventByStatus[item[0]];
    const description = index === currentIndex ? "مرحله فعلی" : event ? formatDate(event.created_at) : index < currentIndex ? "انجام شده" : "در انتظار";
    row.appendChild(create("small", "", description));
    target.appendChild(row);
  });
}
function renderTrackResult(order) {
  const box = $("trackResult");
  box.innerHTML = "";
  box.hidden = false;
  const summary = create("div", "track-summary");
  const heading = create("h3", "", order.brand_name || "سفارش خیال هنر");
  const pill = create("span", "status-pill", (order.status_label || "در جریان") + (order.closed_at ? " · پروژه بسته شده" : ""));
  summary.append(heading, pill);
  const meta = create("p", "muted", "کد " + order.tracking_code + " · ثبت " + formatDate(order.created_at) + " · زمان درخواستی " + formatMoney(order.deadline_days) + " روز");
  const timeline = create("div", "timeline");
  renderTimeline(timeline, order.status, order.status_events, false);
  const amounts = create("div", "track-events");
  const first = create("div", "track-event");
  first.append(create("b", "", formatMoney(order.estimate_min) + " تا " + formatMoney(order.estimate_max) + " تومان"), create("small", "", "تخمین اولیه"));
  const second = create("div", "track-event");
  second.append(create("b", "", order.final_price == null ? "پس از بررسی اعلام می‌شود" : formatMoney(order.final_price) + " تومان"), create("small", "", "قیمت نهایی تأییدشده"));
  amounts.append(first, second);
  box.append(summary, meta, timeline, amounts);
}
async function handleAccess(event) {
  event.preventDefault();
  notice("accessNotice", "");
  const button = $("accessForm").querySelector("button");
  button.disabled = true;
  const order = {
    tracking_code: $("accessCode").value.trim().toUpperCase(),
    access_key: $("accessKey").value.trim()
  };
  try {
    state.activeOrder = order;
    await enterWorkspace(true);
  } catch (error) {
    state.activeOrder = null;
    sessionStorage.removeItem("khial_order_access");
    notice("accessNotice", error.message, true);
  } finally {
    button.disabled = false;
  }
}
async function enterWorkspace(showErrors) {
  const order = state.activeOrder || getStoredOrder();
  if (!order) return;
  state.activeOrder = order;
  const detail = await api("track", { tracking_code: order.tracking_code });
  const result = await api("messages", order);
  state.messages = result.messages || [];
  sessionStorage.setItem("khial_order_access", JSON.stringify(order));
  $("customerWorkspace").hidden = false;
  $("accessPanel").hidden = true;
  $("workspaceCode").textContent = order.tracking_code;
  renderCustomerMessages();
  renderWorkspaceSide(detail);
  startPolling();
}
function renderCustomerMessages() {
  const box = $("chatMessages");
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = "";
  if (!state.messages.length) box.appendChild(create("p", "muted", "هنوز پیامی در این گفتگو ثبت نشده است."));
  state.messages.forEach(message => {
    const role = message.sender_role || "system";
    const item = create("article", "chat-message " + role);
    const header = create("div", "msg-head");
    header.append(create("b", "", message.sender_label || "خیال هنر"), create("time", "", formatDate(message.created_at)));
    item.appendChild(header);
    if (message.body) item.appendChild(create("p", "", message.body));
    const files = create("div", "message-files");
    (message.attachments || []).forEach(file => {
      if (file.locked || !file.url) {
        files.appendChild(create("span", "message-file locked", "قفل فایل نهایی · پس از تأیید پرداخت"));
      } else {
        const link = create("a", "message-file", "دریافت " + (file.name || "فایل"));
        link.href = file.url;
        link.target = "_blank";
        link.rel = "noopener";
        files.appendChild(link);
      }
    });
    if (files.childNodes.length) item.appendChild(files);
    box.appendChild(item);
  });
  if (nearBottom) box.scrollTop = box.scrollHeight;
}
function renderWorkspaceSide(order) {
  const labels = {
    submitted: "سفارش ثبت شده",
    review: "در انتظار بررسی",
    designing: "در حال طراحی",
    customer_review: "در انتظار تأیید مشتری",
    revisions: "در مرحله اصلاحات",
    ready: "آماده تحویل",
    completed: "تکمیل شده"
  };
  renderTimeline($("workspaceTimeline"), order.status, order.status_events, true);
  const closed = !!order.closed_at;
  $("workspaceClosedNotice").hidden = !closed;
  $("chatText").disabled = closed;
  $("chatFiles").disabled = closed;
  $("sendMessage").disabled = closed;
  const payment = $("paymentState");
  payment.textContent = order.payment_confirmed
    ? "رسید پرداخت توسط مدیریت تأیید شده است. فایل نهایی در صورت بارگذاری قابل دریافت خواهد بود."
    : "هنوز پرداخت سفارش توسط مدیریت تأیید نشده است. ارسال رسید به‌تنهایی دسترسی فایل نهایی را باز نمی‌کند.";
  $("receiptBox").hidden = !!order.payment_confirmed || closed;
  $("sendReceipt").hidden = !!order.payment_confirmed || closed;
  $("receiptFile").disabled = closed;
  $("sendReceipt").disabled = closed;
  const delivery = $("deliveryBox");
  delivery.innerHTML = "";
  if (order.payment_confirmed && order.delivery_unlocked) {
    const deliveredFiles = [];
    state.messages.forEach(message => (message.attachments || []).forEach(file => {
      if (file.is_delivery && file.name && file.url && !file.locked) deliveredFiles.push(file);
    }));
    if (deliveredFiles.length) {
      deliveredFiles.forEach(file => {
        const link = create("a", "delivery-link", "↓ " + file.name);
        link.href = file.url;
        link.target = "_blank";
        link.rel = "noopener";
        delivery.appendChild(link);
      });
    } else {
      delivery.appendChild(create("p", "muted", "پرداخت تأیید شده؛ فایل نهایی هنوز بارگذاری نشده است."));
    }
  } else {
    delivery.appendChild(create("p", "muted", "فایل‌های نهایی تا تأیید رسید پرداخت قفل هستند."));
  }
}
async function refreshWorkspace() {
  if (!state.activeOrder) return;
  try {
    const [messages, order] = await Promise.all([
      api("messages", state.activeOrder),
      api("track", { tracking_code: state.activeOrder.tracking_code })
    ]);
    state.messages = messages.messages || [];
    renderCustomerMessages();
    renderWorkspaceSide(order);
  } catch {}
}
function startPolling() {
  clearInterval(state.pollId);
  state.pollId = setInterval(refreshWorkspace, 12000);
}
async function handleSendMessage(event) {
  event.preventDefault();
  if (!state.activeOrder) return;
  const button = $("sendMessage");
  button.disabled = true;
  notice("chatNotice", "");
  try {
    const attachments = [];
    for (const file of state.chatFiles.slice(0, 8)) attachments.push(await uploadCustomerFile(file, "chat"));
    await api("send_message", {
      tracking_code: state.activeOrder.tracking_code,
      access_key: state.activeOrder.access_key,
      body: $("chatText").value.trim(),
      attachments
    });
    $("chatText").value = "";
    $("chatFiles").value = "";
    state.chatFiles = [];
    $("chatFileNames").textContent = "";
    await refreshWorkspace();
    toast("پیام ارسال شد.");
  } catch (error) {
    notice("chatNotice", error.message, true);
  } finally {
    button.disabled = false;
  }
}
async function handleReceipt() {
  if (!state.activeOrder) return;
  const file = $("receiptFile").files[0];
  if (!file) {
    notice("receiptNotice", "ابتدا تصویر یا فایل رسید پرداخت را انتخاب کن.", true);
    return;
  }
  $("sendReceipt").disabled = true;
  notice("receiptNotice", "");
  try {
    const uploaded = await uploadCustomerFile(file, "receipt");
    const result = await api("submit_receipt", Object.assign({
      tracking_code: state.activeOrder.tracking_code,
      access_key: state.activeOrder.access_key
    }, uploaded));
    notice("receiptNotice", result.message || "رسید برای مدیریت ارسال شد.");
    $("receiptFile").value = "";
    await refreshWorkspace();
  } catch (error) {
    notice("receiptNotice", error.message, true);
  } finally {
    $("sendReceipt").disabled = false;
  }
}
function closeWorkspace() {
  clearInterval(state.pollId);
  state.activeOrder = null;
  state.messages = [];
  sessionStorage.removeItem("khial_order_access");
  $("customerWorkspace").hidden = true;
  $("accessPanel").hidden = false;
  $("accessForm").reset();
}

/* ---------------------- Admin tools ---------------------- */
async function loadAdmin() {
  if (!isAdmin()) {
    $("adminGate").hidden = false;
    $("adminApp").hidden = true;
    return;
  }
  try {
    const result = await api("admin_list", {}, true);
    state.adminOrders = result.orders || [];
    $("adminGate").hidden = true;
    $("adminApp").hidden = false;
    renderAdminOrders();
    await loadAdminPrices();
  } catch (error) {
    $("adminGate").hidden = false;
    $("adminApp").hidden = true;
    notice("pricesNotice", error.message, true);
  }
}
function renderAdminOrders() {
  const box = $("adminOrders");
  box.innerHTML = "";
  if (!state.adminOrders.length) {
    box.appendChild(create("div", "empty-state", "هنوز سفارشی ثبت نشده است."));
    return;
  }
  state.adminOrders.forEach(order => {
    const button = create("button", "admin-order" + (state.adminOrderId === order.id ? " active" : ""));
    button.type = "button";
    button.appendChild(create("b", "", order.brand_name + " · " + order.customer_name));
    button.appendChild(create("small", "", order.tracking_code + " · " + formatDate(order.created_at)));
    const meta = create("div", "admin-order-meta");
    meta.append(create("small", "", order.closed_at ? "پروژه بسته شده" : (STATUSES.find(item => item[0] === order.status) || ["", "در جریان"])[1]), create("small", "", formatMoney(order.estimate_max) + " تومان"));
    button.appendChild(meta);
    button.addEventListener("click", () => loadAdminDetail(order.id));
    box.appendChild(button);
  });
}
async function loadAdminDetail(orderId) {
  state.adminOrderId = orderId;
  renderAdminOrders();
  const box = $("adminDetail");
  box.innerHTML = "";
  box.appendChild(create("div", "empty-state", "در حال دریافت جزئیات سفارش…"));
  try {
    const result = await api("admin_detail", { order_id: orderId }, true);
    renderAdminDetail(result);
  } catch (error) {
    box.innerHTML = "";
    box.appendChild(create("div", "empty-state", error.message));
  }
}
function renderAdminDetail(result) {
  const order = result.order;
  const box = $("adminDetail");
  box.innerHTML = "";
  box.appendChild(create("h3", "", order.brand_name + " · " + order.tracking_code));
  const projectActions = create("div", "admin-project-actions");
  const closeProject = create("button", "secondary-button", order.closed_at ? "بازکردن پروژه" : "بستن پروژه");
  closeProject.type = "button";
  closeProject.addEventListener("click", async () => {
    closeProject.disabled = true;
    try {
      await api("admin_set_closed", { order_id: order.id, closed: !order.closed_at }, true);
      toast(order.closed_at ? "پروژه دوباره فعال شد." : "پروژه بسته شد.");
      await loadAdmin();
      await loadAdminDetail(order.id);
    } catch (error) {
      toast(error.message);
      closeProject.disabled = false;
    }
  });
  const deleteProject = create("button", "danger-button", "حذف دائمی پروژه");
  deleteProject.type = "button";
  deleteProject.addEventListener("click", async () => {
    const confirmed = window.confirm("پروژه «" + order.brand_name + "» با کد " + order.tracking_code + " و تمام پیام‌ها، سوابق و فایل‌های آن برای همیشه حذف شود؟ این کار قابل بازگشت نیست.");
    if (!confirmed) return;
    deleteProject.disabled = true;
    try {
      const result = await api("admin_delete_order", { order_id: order.id }, true);
      state.adminOrderId = null;
      await loadAdmin();
      $("adminDetail").innerHTML = "";
      $("adminDetail").appendChild(create("div", "empty-state", "پروژه و " + formatMoney(result.deleted_files || 0) + " فایل مرتبط حذف شدند."));
      toast("پروژه و فایل‌های آن حذف شدند.");
    } catch (error) {
      toast(error.message);
      deleteProject.disabled = false;
    }
  });
  projectActions.append(closeProject, deleteProject);
  box.appendChild(projectActions);
  const data = create("div", "admin-data");
  const items = [
    ["مشتری", order.customer_name], ["راه ارتباطی", order.contact],
    ["خدمت", (state.pricing && state.pricing.services[order.service_type] && state.pricing.services[order.service_type].label) || order.service_type],
    ["زمان تحویل", String(order.deadline_days) + " روز"],
    ["سبک", order.preferred_style || "—"], ["رنگ‌ها", order.suggested_colors || "—"],
    ["بودجه", order.budget || "—"], ["پیچیدگی", complexityLabels[order.complexity] || order.complexity],
    ["تعداد طرح", String(order.concepts)], ["تخمین", formatMoney(order.estimate_min) + " تا " + formatMoney(order.estimate_max) + " تومان"]
  ];
  items.forEach(item => {
    const cell = create("div");
    cell.append(create("small", "", item[0]), create("b", "", item[1]));
    data.appendChild(cell);
  });
  box.appendChild(data);
  box.appendChild(create("div", "admin-idea", order.idea));
  const controls = create("div", "admin-controls");
  const statusField = create("label", "field");
  statusField.appendChild(create("span", "", "وضعیت سفارش"));
  const statusSelect = document.createElement("select");
  statusSelect.id = "adminStatus";
  STATUSES.forEach(item => {
    const option = create("option", "", item[1]);
    option.value = item[0];
    statusSelect.appendChild(option);
  });
  statusSelect.value = order.status;
  statusSelect.disabled = !!order.closed_at;
  statusField.appendChild(statusSelect);
  const priceField = create("label", "field");
  priceField.appendChild(create("span", "", "قیمت نهایی (تومان)"));
  const priceInput = document.createElement("input");
  priceInput.id = "adminFinalPrice";
  priceInput.type = "number";
  priceInput.min = "0";
  priceInput.value = order.final_price == null ? "" : order.final_price;
  priceInput.disabled = !!order.closed_at;
  priceField.appendChild(priceInput);
  const noteField = create("label", "field");
  noteField.appendChild(create("span", "", "یادداشت یا توضیح برای مشتری"));
  const noteInput = document.createElement("input");
  noteInput.id = "adminStatusNote";
  noteInput.placeholder = "اختیاری";
  noteInput.disabled = !!order.closed_at;
  noteField.appendChild(noteInput);
  controls.append(statusField, priceField, noteField);
  box.appendChild(controls);
  const actions = create("div", "admin-control-actions");
  const save = create("button", "primary-button", "ذخیره وضعیت و قیمت");
  save.type = "button";
  save.disabled = !!order.closed_at;
  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      await api("admin_update", {
        order_id: order.id,
        status: statusSelect.value,
        final_price: priceInput.value,
        note: noteInput.value
      }, true);
      toast("اطلاعات سفارش به‌روزرسانی شد.");
      await loadAdmin();
      await loadAdminDetail(order.id);
    } catch (error) { toast(error.message); }
    finally { save.disabled = false; }
  });
  actions.appendChild(save);
  box.appendChild(actions);

  const receipt = create("div", "admin-receipt");
  receipt.appendChild(create("b", "", "رسید پرداخت"));
  receipt.appendChild(create("p", "", order.payment_confirmed ? "رسید تأیید شده و دریافت فایل‌ها آزاد است." : order.payment_receipt_path ? "رسید ارسال شده و منتظر تأیید مدیریت است." : "هنوز رسیدی ارسال نشده است."));
  if (order.receipt_url) {
    const link = create("a", "text-button", "مشاهده رسید ↗");
    link.href = order.receipt_url;
    link.target = "_blank";
    link.rel = "noopener";
    receipt.appendChild(link);
  }
  const confirm = create("button", "secondary-button", order.payment_confirmed ? "پرداخت تأیید شده" : "تأیید پرداخت و آزادسازی تحویل");
  confirm.type = "button";
  confirm.disabled = !!order.payment_confirmed || !order.payment_receipt_path || !!order.closed_at;
  confirm.addEventListener("click", async () => {
    confirm.disabled = true;
    try {
      await api("admin_confirm_payment", { order_id: order.id }, true);
      toast("پرداخت تأیید شد و دسترسی فایل‌های نهایی باز شد.");
      await loadAdmin();
      await loadAdminDetail(order.id);
    } catch (error) { toast(error.message); confirm.disabled = false; }
  });
  receipt.appendChild(confirm);
  box.appendChild(receipt);

  const upload = create("div", "admin-upload");
  upload.appendChild(create("b", "", "بارگذاری فایل نهایی پروژه"));
  const uploadInput = document.createElement("input");
  uploadInput.type = "file";
  uploadInput.multiple = true;
  uploadInput.disabled = !!order.closed_at;
  uploadInput.accept = "image/*,.pdf,.zip,.ai,.eps,.psd,.svg,.doc,.docx,.ppt,.pptx,.xls,.xlsx";
  const uploadButton = create("button", "primary-button", "بارگذاری و افزودن به تحویل");
  uploadButton.type = "button";
  uploadButton.disabled = !!order.closed_at;
  uploadButton.addEventListener("click", async () => {
    const files = Array.from(uploadInput.files || []);
    if (!files.length) { toast("فایل تحویل را انتخاب کن."); return; }
    uploadButton.disabled = true;
    try {
      for (const file of files) {
        const uploaded = await uploadAdminFile(file, order.id);
        await api("admin_attach_delivery", Object.assign({ order_id: order.id }, uploaded), true);
      }
      uploadInput.value = "";
      toast("فایل نهایی به سفارش اضافه شد.");
      await loadAdminDetail(order.id);
    } catch (error) { toast(error.message); }
    finally { uploadButton.disabled = false; }
  });
  upload.append(uploadInput, uploadButton);
  box.appendChild(upload);

  box.appendChild(create("h3", "", "گفتگوی سفارش"));
  const chat = create("div", "admin-chat");
  (result.messages || []).forEach(message => {
    const row = create("div", "admin-chat-entry");
    row.append(create("small", "", (message.sender_label || message.sender_role) + " · " + formatDate(message.created_at)));
    if (message.body) row.appendChild(create("div", "", message.body));
    (message.attachments || []).forEach(file => {
      if (file.url) {
        const a = create("a", "text-button", "دریافت " + file.name);
        a.href = file.url;
        a.target = "_blank";
        a.rel = "noopener";
        row.appendChild(a);
      }
    });
    chat.appendChild(row);
  });
  box.appendChild(chat);
  const replyForm = create("form", "admin-reply");
  const replyInput = document.createElement("input");
  replyInput.placeholder = "پاسخ به مشتری…";
  replyInput.maxLength = 5000;
  replyInput.disabled = !!order.closed_at;
  const replyButton = create("button", "primary-button", "ارسال پاسخ");
  replyButton.type = "submit";
  replyButton.disabled = !!order.closed_at;
  replyForm.append(replyInput, replyButton);
  replyForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!replyInput.value.trim()) return;
    replyButton.disabled = true;
    try {
      await api("admin_reply", { order_id: order.id, body: replyInput.value.trim() }, true);
      replyInput.value = "";
      await loadAdminDetail(order.id);
      toast("پاسخ برای مشتری ارسال شد.");
    } catch (error) { toast(error.message); }
    finally { replyButton.disabled = false; }
  });
  box.appendChild(replyForm);
}
function priceInput(kind, key, prop, value, step, label) {
  const field = create("label", "field price-input-field");
  field.appendChild(create("span", "", label || key));
  const input = document.createElement("input");
  input.type = "number";
  input.min = "0";
  input.step = step || "1000";
  input.value = value;
  input.dataset.priceKind = kind;
  input.dataset.priceKey = key;
  input.dataset.priceProp = prop;
  field.appendChild(input);
  return field;
}
function renderPricingFields(pricing) {
  const box = $("pricingFields");
  box.innerHTML = "";
  box.appendChild(create("p", "muted", "همه مبالغ بر حسب تومان هستند. قیمت نهایی هر سفارش پس از بررسی مدیر تأیید می‌شود."));
  const services = create("div", "price-section");
  services.appendChild(create("h4", "", "قیمت پایه خدمات"));
  const serviceGrid = create("div", "pricing-grid");
  Object.keys(pricing.services || {}).forEach(key => {
    const item = pricing.services[key];
    serviceGrid.appendChild(priceInput("service", key, "base", item.base, "1000", item.label || key));
  });
  services.appendChild(serviceGrid);
  box.appendChild(services);
  const complexities = create("div", "price-section");
  complexities.appendChild(create("h4", "", "ضریب پیچیدگی طراحی"));
  const complexityGrid = create("div", "pricing-grid");
  ["simple", "medium", "complex"].forEach(key => {
    const item = pricing.complexity[key];
    complexityGrid.appendChild(priceInput("complexity", key, "multiplier", item.multiplier, "0.05", (item.label || complexityLabels[key]) + " · ضریب"));
  });
  complexities.appendChild(complexityGrid);
  box.appendChild(complexities);
  const extras = create("div", "price-section");
  extras.appendChild(create("h4", "", "امکانات اضافی"));
  const extraGrid = create("div", "pricing-grid");
  Object.keys(pricing.extras || {}).forEach(key => {
    const item = pricing.extras[key];
    extraGrid.appendChild(priceInput("extra", key, "price", item.price, "1000", item.label || key));
  });
  extras.appendChild(extraGrid);
  box.appendChild(extras);
  const count = create("div", "price-section");
  count.appendChild(create("h4", "", "طرح‌های بیشتر"));
  const countGrid = create("div", "pricing-grid");
  countGrid.appendChild(priceInput("concept", "extraConceptPrice", "price", pricing.extraConceptPrice, "1000", "هزینه هر طرح اضافه"));
  count.appendChild(countGrid);
  box.appendChild(count);
}
async function loadAdminPrices() {
  const result = await api("prices", {});
  state.adminPricing = result.pricing;
  renderPricingFields(result.pricing);
}
async function saveAdminPrices() {
  const button = $("savePrices");
  button.disabled = true;
  notice("pricesNotice", "");
  try {
    const pricing = JSON.parse(JSON.stringify(state.adminPricing));
    $("pricingFields").querySelectorAll("input[data-price-kind]").forEach(input => {
      const kind = input.dataset.priceKind;
      const key = input.dataset.priceKey;
      const prop = input.dataset.priceProp;
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0) throw new Error("همه قیمت‌ها و ضرایب باید عدد معتبر و غیرمنفی باشند.");
      if (kind === "service") pricing.services[key].base = Math.round(value);
      else if (kind === "complexity") pricing.complexity[key].multiplier = value;
      else if (kind === "extra") pricing.extras[key].price = Math.round(value);
      else if (kind === "concept") pricing.extraConceptPrice = Math.round(value);
    });
    await api("admin_save_prices", { pricing }, true);
    state.adminPricing = pricing;
    state.pricing = pricing;
    renderPricingFields(pricing);
    renderServiceOptions();
    renderExtras();
    updateEstimate();
    notice("pricesNotice", "تنظیمات قیمت با موفقیت ذخیره شد.");
    toast("قیمت‌ها ذخیره شدند.");
  } catch (error) {
    notice("pricesNotice", error.message, true);
  } finally {
    button.disabled = false;
  }
}
function setAdminTab(name) {
  document.querySelectorAll(".admin-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.adminTab === name));
  $("adminOrdersPane").hidden = name !== "orders";
  $("adminPricesPane").hidden = name !== "prices";
}
function bindEvents() {
  $("orderForm").addEventListener("submit", handleSubmit);
  $("orderForm").addEventListener("change", updateEstimate);
  $("orderForm").addEventListener("input", updateEstimate);
  $("trackForm").addEventListener("submit", handleTrack);
  $("accessForm").addEventListener("submit", handleAccess);
  $("chatForm").addEventListener("submit", handleSendMessage);
  $("sendReceipt").addEventListener("click", handleReceipt);
  $("closeWorkspace").addEventListener("click", closeWorkspace);
  $("referenceFiles").addEventListener("change", event => {
    state.referenceFiles = Array.from(event.target.files || []);
    renderReferenceFiles();
  });
  $("chatFiles").addEventListener("change", event => {
    state.chatFiles = Array.from(event.target.files || []);
    $("chatFileNames").textContent = state.chatFiles.map(file => file.name).join("، ");
  });
  $("refreshOrders").addEventListener("click", loadAdmin);
  $("savePrices").addEventListener("click", saveAdminPrices);
  document.querySelectorAll(".admin-tab").forEach(tab => tab.addEventListener("click", () => setAdminTab(tab.dataset.adminTab)));
  window.addEventListener("focus", () => { if (!document.hidden && state.activeOrder) refreshWorkspace(); });
}

async function initialize() {
  bindEvents();
  await loadPricing();
  if (isAdmin()) await loadAdmin();
  const saved = getStoredOrder();
  if (saved) {
    $("accessCode").value = saved.tracking_code;
    $("accessKey").value = saved.access_key;
    state.activeOrder = saved;
    try { await enterWorkspace(false); } catch { closeWorkspace(); }
  }
  const search = new URLSearchParams(location.search);
  const code = search.get("code");
  if (code) {
    $("trackCode").value = code;
    $("accessCode").value = code;
    location.hash = "#tracking";
  }
}
initialize().catch(error => toast(error.message));
})();