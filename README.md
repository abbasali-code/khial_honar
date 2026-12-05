# خیال هنر | Khial Honar

وب‌سایت فارسی «خیال هنر» برای معرفی خدمات طراحی لوگو، لوگوتایپ و تایپوگرافی.

## مشاهده وب‌سایت

پس از فعال‌سازی GitHub Pages:
https://abbasali-code.github.io/khial_honar/

## اجرا به‌صورت محلی

فایل `index.html` را در مرورگر باز کنید.

## فناوری‌ها

- HTML
- CSS
- JavaScript

---

# Khial Honar

A Persian RTL website showcasing logo design, logotype, and typography services.

## Live website

https://abbasali-code.github.io/khial_honar/

## Run locally

Open `index.html` in a modern web browser.

## Technologies

- HTML
- CSS
- JavaScript

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).


## SEO, accessibility and performance

See [SEO-ACCESSIBILITY.md](./SEO-ACCESSIBILITY.md) for the search indexing checklist and maintenance guidance.

Public discovery files: [robots.txt](./robots.txt), [sitemap.xml](./sitemap.xml), [llms.txt](./llms.txt), [web app manifest](./site.webmanifest), and [custom 404 page](./404.html).

The student workspace is intentionally excluded from search indexing. Submit the sitemap in Google Search Console after deployment; indexing is controlled by search engines and cannot be guaranteed.

## ثبت سفارش و پیگیری پروژه

صفحه‌ی مستقل سفارش‌ها در [orders.html](./orders.html) قرار دارد و شامل این امکانات است:

- فرم کامل ثبت سفارش طراحی، دریافت فایل مرجع و کد پیگیری اختصاصی
- تخمین زنده‌ی هزینه بر اساس خدمت، پیچیدگی، تعداد طرح و امکانات انتخابی
- گفتگوی خصوصی مشتری و مدیریت همراه با ارسال تصویر و فایل
- تایم‌لاین هفت‌مرحله‌ای وضعیت سفارش
- ارسال رسید پرداخت و قفل بودن فایل تحویل تا تأیید رسید توسط مدیر
- پنل مدیریت سفارش‌ها، پاسخ‌گویی، تغییر وضعیت، تعیین قیمت نهایی و تنظیم تعرفه‌ها

### زیرساخت سفارش‌ها

- مهاجرت دیتابیس: supabase/migrations/20261205121000_create_design_orders_system.sql
- تابع امن Supabase: supabase/functions/design-orders/index.ts
- فایل‌های سفارش در باکت خصوصی khial-order-files نگهداری می‌شوند.
- دسترسی مرورگر به جدول‌های سفارش مسدود است؛ ارتباط از طریق Edge Function انجام می‌شود.
- کلید دسترسی گفتگو به شکل هش‌شده ذخیره می‌شود. کد پیگیری برای مشاهده‌ی وضعیت و کلید خصوصی برای ورود به گفتگو لازم است.
- لینک فایل‌های خصوصی موقت است و فایل نهایی تنها پس از تأیید پرداخت از سمت مدیریت قابل دریافت خواهد بود.

مدیریت سفارش‌ها از بخش «مدیریت سفارش‌ها» در انتهای صفحه‌ی سفارش انجام می‌شود. مدیر ابتدا باید از پنل مدیریت اصلی سایت وارد شده باشد.

مبالغ اولیه‌ی تخمین صرفاً پیش‌فرض هستند و از بخش «تنظیم قیمت‌ها» قابل ویرایش‌اند. قیمت نهایی هر سفارش باید پس از بررسی مدیر ثبت شود.
