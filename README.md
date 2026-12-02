# Arabic Movies & Series — Stremio Add-on

إضافة Stremio لعرض كتالوج أفلام ومسلسلات من البلدان العربية باستخدام TMDB، مع فصل روابط التشغيل في `streams.json`.

## المتطلبات

- Node.js 18 أو أحدث.
- مفتاح TMDB API.
- Stremio لاختبار الإضافة.

## 1. إعداد TMDB

1. أنشئ حسابًا في [TMDB](https://www.themoviedb.org/).
2. افتح [إعدادات API](https://www.themoviedb.org/settings/api).
3. أنشئ مفتاح API.
4. انسخ `.env.example` إلى ملف باسم `.env`، ثم ضع المفتاح:

```env
TMDB_API_KEY=YOUR_TMDB_API_KEY
PORT=7000
STREAM_PROVIDER_URL=
STREAM_PROVIDER_TOKEN=
STREAM_PROVIDER_TIMEOUT=12000
```

لا ترفع `.env` إلى GitHub. الملف مستثنى في `.gitignore`.

## 2. التثبيت والتشغيل محليًا

من داخل مجلد المشروع:

```bash
npm install
npm start
```

ثم افتح:

```text
http://127.0.0.1:7000/manifest.json
```

يجب أن يظهر JSON يحتوي على تعريف الإضافة.

في Stremio على الجهاز نفسه، ثبّت الإضافة باستخدام:

```text
http://127.0.0.1:7000/manifest.json
```

`127.0.0.1` يعمل على الجهاز الذي يشغّل الخادم فقط. لا تستخدمه على هاتفك للإشارة إلى كمبيوتر آخر.

## 3. إضافة روابط التشغيل

عدّل `streams.json`. استخدم معرّف TMDB للفيلم، أو مفتاح الحلقة `TMDB_ID:SEASON:EPISODE`.

مثال توضيحي — استبدل الروابط بروابط تملك حق استخدامها:

```json
{
  "movie": {
    "550": [
      {
        "title": "سيرفر HD",
        "url": "https://your-domain.example/path/movie.mp4"
      }
    ]
  },
  "series": {
    "1399:1:1": [
      {
        "title": "الحلقة 1 - HD",
        "url": "https://your-domain.example/path/episode-1.mp4"
      }
    ]
  }
}
```

يقبل المشروع روابط HTTP وHTTPS. يجب أن تكون الروابط قابلة للوصول مباشرة من Stremio وأن يكون لديك الحق في توزيع المحتوى.

### ربط مزوّد تشغيل خارجي مرخّص (اختياري)

يمكنك بدل إدخال كل رابط يدويًا ضبط متغيرات البيئة التالية في Render:

- `STREAM_PROVIDER_URL`: عنوان API الخاص بمزوّد التشغيل الذي تملك حق استخدامه.
- `STREAM_PROVIDER_TOKEN`: رمز الوصول (اختياري)، ويرسل كـ Bearer token.
- `STREAM_PROVIDER_TIMEOUT`: مهلة الطلب بالميلي ثانية (اختياري، الافتراضي 12000).

ستضيف الإضافة تلقائيًا معاملَي `type` و`id` إلى العنوان. يجب أن يعيد المزوّد JSON بهذا الشكل:

```json
{
  "streams": [
    { "title": "مصدر مرخّص", "url": "https://example.com/video.mp4" }
  ]
}
```

للفيلم تكون `type=movie` و`id=ar_movie_<TMDB_ID>`، وللحلقة تكون `type=series` و`id=ar_series_<TMDB_ID>:<SEASON>:<EPISODE>`. تُدمج روابط المزوّد مع الروابط الموجودة في `streams.json`، وتُحذف الروابط المكررة. عند تعطل المزوّد تبقى الإضافة تعمل وتعرض المصادر المحلية إن وجدت.

## 4. اختبار نقاط النهاية

- Manifest: `/manifest.json`
- كتالوج الأفلام: `/catalog/movie/ar_movies_cat.json`
- كتالوج المسلسلات: `/catalog/series/ar_series_cat.json`

للبحث استخدم معاملات Stremio المناسبة أو جرّب البحث من واجهة التطبيق.

## 5. النشر على Render

1. ارفع ملفات المشروع إلى مستودع GitHub.
2. لا ترفع `.env` أو `node_modules`.
3. افتح [Render Dashboard](https://dashboard.render.com/).
4. اختر **New → Web Service** واربط مستودع GitHub.
5. الإعدادات:
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: Free (إذا كانت متاحة لحسابك/منطقتك)
6. من **Environment** أضف:
   - `TMDB_API_KEY` = مفتاح TMDB
   - `STREAM_PROVIDER_URL` و`STREAM_PROVIDER_TOKEN` إذا كان لديك مزوّد تشغيل مرخّص.
   - لا تضبط `PORT` يدويًا؛ Render يمرره تلقائيًا.
7. اضغط Deploy وانتظر نجاح النشر.
8. افتح `https://YOUR-SERVICE.onrender.com/manifest.json`.
9. انسخ الرابط وثبّته في Stremio.

## 6. تحديث streams.json بعد النشر

إذا عدّلت `streams.json` في GitHub، سيحتاج Render عادةً إلى نشر نسخة جديدة حتى تصل التعديلات إلى الخادم. يمكن تفعيل Auto-Deploy من إعدادات الخدمة.

للتحديث دون إعادة نشر، انقل التخزين إلى قاعدة بيانات أو خدمة JSON خارجية، مع ضبط صلاحيات الوصول.

## ملاحظات

- كتالوج الاستكشاف يفلتر حسب بلدان الإنتاج العربية المذكورة في `index.js`. هذا لا يضمن أن كل عمل عربي سيظهر، لأن TMDB يعتمد على بيانات البلدان المتاحة لديه.
- بحث TMDB النصي قد يعيد أعمالًا غير عربية؛ واجهة البحث ليست مقيّدة ببلد الإنتاج في هذا الإصدار.
- TMDB يوفر البيانات الوصفية والملصقات، ولا يوفر روابط مشاهدة.
- أضف إسناد TMDB المطلوب، وراجع شروط TMDB الحالية. هذه الإضافة مستقلة وغير معتمدة من TMDB.
- الخطة المجانية في Render قد توقف الخدمة عند الخمول، وقد يكون أول طلب بعد ذلك بطيئًا.
