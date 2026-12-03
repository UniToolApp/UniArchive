<p align="center"><img src="docs/assets/banner.svg" alt="UniArchive" width="100%"></p>

<p align="center"><a href="https://github.com/iraqi-man1/UniArchive/releases/latest"><img src="https://img.shields.io/badge/Download_for_Windows-تنزيل-2e7d57?style=for-the-badge&logo=windows" alt="Download"></a></p>

# UniArchive — أرشيف الجامعة الإلكتروني

برنامج سطح مكتب (Windows) لأرشفة كتب الجامعة ووثائقها: الوارد والصادر والمذكرات والأوامر الجامعية والتعاميم والشهادات، مع النسخ الممسوحة. يعمل بدون إنترنت، بالعربية والإنكليزية، وواجهته من عائلة **UniOMR** (نفس الألوان والشريط والحركات).

A Windows desktop app that archives a university's letters and records with their scanned copies. Fully offline, Arabic-first with full English, built to the *UniOMR UI Specification*.

## الميزات · Features

- **الوثائق:** رقم وتاريخ وموضوع وجهة وقسم وتصنيف وكلمات مفتاحية وسرية وأولوية وحالة وموعد متابعة ومكان الحفظ الورقي، ووثائق مرتبطة، وسجل تغييرات لكل وثيقة.
- **المرفقات:** PDF وصور وأي ملف، تُحفظ داخل البرنامج (IndexedDB) وتُعاين فيه. اسحب الملفات إلى أي صفحة: في القوائم يصبح كل ملف وثيقة جديدة، وفي صفحة الوثيقة تُرفق بها.
- **المتابعة:** شارة على الشريط بعدد المتأخر، و Enter ينقلك للوثيقة التالية.
- **التقارير:** حسب الشهر والنوع والقسم والحالة وأكثر الجهات، تصدير Excel (CSV بترميز UTF-8) وطباعة، ولغة التصدير مستقلة عن لغة الواجهة.
- **البيانات:** نسخة احتياطية بملف واحد واستيرادها، سلة محذوفات مع تراجع، Ctrl+Z / Ctrl+Y، و«جرّب مثالاً» ينشئ جامعة و60 وثيقة.
- **الواجهة:** الشريط بالأعلى (افتراضي) أو يمين أو يسار أو دوك سفلي بتكبير يشبه macOS؛ كامل أو أيقونات أو إخفاء تلقائي؛ ترتيب بالضغط المطوّل؛ داكن/فاتح/النظام؛ 4 ألوان؛ لون الشريط؛ خلفية الصفحة؛ الكثافة؛ حجم النص؛ تقليل الحركة.
- **لا شيء افتراضي من المتصفح:** القوائم المنسدلة والتقويم ومربعات الاختيار والمفاتيح والتلميحات وقائمة الزر الأيمن ونوافذ التأكيد كلها مصممة خصيصاً، وأزرار النافذة داخل الشريط.
- **التحديث من GitHub:** API + latest + Atom احتياطي، تنزيل مع شريط تقدم، تحقق SHA-256، ثم تثبيت وإعادة تشغيل.

## الأيقونة وشاشة البداية · Icon and splash

شاشة البداية والإغلاق مبنية على وصفة UniOMR («App icon, splash and close animations»): الأيقونة تقفز للداخل، والهالة الذهبية تتفتح، والورقة تطلع من الصندوق، والنقاط تظهر وحدة بعد الثانية، وشريط ذهبي لامع. عند الإغلاق يظهر «تم حفظ عملك».

```bash
NODE_PATH=$(npm root -g) node scripts/render-icons.mjs   # docs/assets/icon.png و icon-1024.png وصورة المشاركة
npx tauri icon docs/assets/icon-1024.png                 # كل أحجام الأيقونة
```

## التشغيل · Development

```bash
npm install
npm run dev          # المتصفح على http://localhost:1430
npx tauri dev        # برنامج سطح المكتب
npm test             # اختبارات الواجهة
```

```bash
cd src-tauri && cargo test
```

المتطلبات: Node 22، Rust stable، و WebView2 على Windows.

## الإصدار · Releasing

1. `npm run bump 1.0.1` يكتب الرقم في `package.json` و `tauri.conf.json` و `Cargo.toml` و `Cargo.lock`.
2. أضف قسم `## v1.0.1` في `CHANGELOG.md` (بالعربي).
3. ادمج إلى `main`. سير العمل في GitHub Actions يشغّل الاختبارات، يبني NSIS (عربي + إنكليزي) و MSI، يجري فحص تحديث حقيقي، ثم ينشر «UniArchive v1.0.1» مع `SHA256SUMS.txt` إن لم يكن منشوراً.

المستودع يجب أن يبقى **عاماً** حتى يعمل التحديث من داخل البرنامج.

## البنية · Structure

```
src/lib          البيانات (IndexedDB)، الإعدادات، الترجمة، التحديثات، الاستيراد والتصدير
src/components   ui/ عناصر الواجهة المخصصة · shell/ الشريط والدوك والنوافذ العائمة
src/pages        الصفحات
src-tauri        نافذة بلا إطار، حفظ الملفات، محرك التحديث (Rust)
```
