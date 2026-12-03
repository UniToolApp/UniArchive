import * as db from "./db";
import { isoFromDate, sleep, uid } from "./cn";
import { t } from "./i18n";
import { useData, newDoc } from "./store";
import type { ArchiveDoc, AttachmentMeta, Category, Department, DocKind, DocStatus, UniversityProfile } from "./types";
import { isCancelled, toast, useJobs, useOverlay } from "./ui";

const DEPTS: [string, string, string, string][] = [
  ["شؤون الطلبة", "SA", "د. سعاد كريم", "#2e7d57"],
  ["الدراسات العليا", "GS", "أ.د. محمد جاسم", "#2b5fb3"],
  ["الشؤون الإدارية", "AD", "م. حيدر علي", "#c25e10"],
  ["الشؤون القانونية", "LG", "م. زينب حسن", "#7c4dbb"],
  ["الشؤون المالية", "FN", "م. عمار فاضل", "#9a5b0b"],
  ["التسجيل", "RG", "م. هدى عباس", "#0e7c86"],
];

const CATS: [string, string, string | null, number][] = [
  ["شؤون الطلبة", "100", null, 25],
  ["القبول المركزي", "110", "100", 25],
  ["الوثائق والتأييدات", "120", "100", 0],
  ["الانضباط الطلابي", "130", "100", 10],
  ["الشؤون العلمية", "200", null, 15],
  ["الدراسات العليا", "210", "200", 25],
  ["البحث العلمي", "220", "200", 10],
  ["الموارد البشرية", "300", null, 50],
  ["التعيينات والعقود", "310", "300", 50],
  ["الإجازات", "320", "300", 5],
  ["المالية والمشتريات", "400", null, 10],
  ["التعاميم الوزارية", "500", null, 0],
];

const PARTIES = [
  "وزارة التعليم العالي والبحث العلمي",
  "دائرة البعثات والعلاقات الثقافية",
  "جهاز الإشراف والتقويم العلمي",
  "دائرة الدراسات والتخطيط والمتابعة",
  "كلية الهندسة",
  "كلية الطب",
  "كلية العلوم",
  "كلية الإدارة والاقتصاد",
  "مديرية التربية",
  "ديوان الرقابة المالية",
  "دائرة صحة المحافظة",
  "الشركة العامة للحاسبات",
];

const SUBJECTS: [DocKind, string, string, string[]][] = [
  ["incoming", "تعليمات القبول المركزي للعام الدراسي الجديد", "110", ["قبول", "تعليمات"]],
  ["incoming", "طلب تأييد صحة صدور وثيقة تخرج", "120", ["تأييد", "وثيقة تخرج"]],
  ["incoming", "استضافة طلبة من جامعات أخرى", "100", ["استضافة"]],
  ["incoming", "مفاتحة بشأن مقاعد الدراسات العليا", "210", ["دراسات عليا", "مقاعد"]],
  ["incoming", "طلب تزويد بإحصائية أعداد الطلبة", "100", ["إحصاء"]],
  ["incoming", "تعميم بخصوص الدوام الرسمي في العطل", "500", ["دوام", "تعميم"]],
  ["incoming", "تدقيق الحسابات الختامية للسنة المالية", "400", ["تدقيق", "حسابات"]],
  ["incoming", "دعوة للمشاركة في مؤتمر علمي دولي", "220", ["مؤتمر"]],
  ["outgoing", "تأييد صحة صدور وثيقة الطالب", "120", ["تأييد"]],
  ["outgoing", "إرسال إحصائية الطلبة المقبولين", "110", ["إحصاء", "قبول"]],
  ["outgoing", "ترشيح أعضاء لجنة مناقشة رسالة ماجستير", "210", ["مناقشة", "ماجستير"]],
  ["outgoing", "طلب تخصيصات مالية لتجهيز المختبرات", "400", ["تخصيصات"]],
  ["outgoing", "إشعار بمباشرة موظف بعد انتهاء الإجازة", "320", ["مباشرة", "إجازة"]],
  ["outgoing", "الإجابة على استفسار بشأن معادلة شهادة", "120", ["معادلة"]],
  ["internal", "تشكيل لجنة جرد الموجودات السنوية", "400", ["لجنة", "جرد"]],
  ["internal", "توزيع جداول الامتحانات النهائية", "200", ["امتحانات"]],
  ["decision", "أمر جامعي بتعيين معيدين جدد", "310", ["تعيين"]],
  ["decision", "أمر جامعي بمنح إجازة دراسية", "320", ["إجازة دراسية"]],
  ["decision", "أمر جامعي بفصل طالب لتجاوز الغياب", "130", ["انضباط", "غياب"]],
  ["circular", "تعميم بشأن ارتداء الزي الموحد", "130", ["زي موحد"]],
  ["circular", "تعميم آلية تقديم البحوث للترقية العلمية", "220", ["ترقية"]],
  ["certificate", "وثيقة تخرج — بكالوريوس هندسة مدنية", "120", ["وثيقة تخرج"]],
  ["certificate", "شهادة تقدير لمشاركة في المعرض العلمي", "220", ["شهادة"]],
];

function rnd<T>(a: T[]) {
  return a[Math.floor(Math.random() * a.length)];
}

/** Draw a simple letter page so demo documents have a real attachment to preview. */
async function letterImage(doc: ArchiveDoc, uni: string): Promise<Blob | null> {
  try {
    const c = document.createElement("canvas");
    c.width = 620; c.height = 877;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#0f4a31"; g.fillRect(0, 0, c.width, 8);
    g.direction = "rtl"; g.textAlign = "right"; g.fillStyle = "#171b22";
    g.font = "700 20px 'Noto Kufi Arabic', sans-serif"; g.fillText(uni, 580, 60);
    g.font = "400 14px 'IBM Plex Sans Arabic', sans-serif"; g.fillStyle = "#5d6573";
    g.fillText(`العدد: ${doc.number}`, 580, 100); g.fillText(`التاريخ: ${doc.date}`, 580, 124);
    g.textAlign = "center"; g.fillStyle = "#171b22"; g.font = "600 17px 'IBM Plex Sans Arabic', sans-serif";
    g.fillText(`م/ ${doc.subject}`, 310, 180);
    g.fillStyle = "#c3c8d1";
    for (let y = 230; y < 640; y += 26) g.fillRect(60 + (y % 3) * 20, y, 500 - (y % 5) * 14, 7);
    g.strokeStyle = "#1f7250"; g.lineWidth = 2; g.beginPath(); g.arc(150, 720, 48, 0, Math.PI * 2); g.stroke();
    g.font = "600 12px 'IBM Plex Sans Arabic', sans-serif"; g.fillStyle = "#1f7250"; g.fillText("ختم", 150, 724);
    return await new Promise((r) => c.toBlob((b) => r(b), "image/png"));
  } catch {
    return null;
  }
}

export async function createDemo() {
  const job = useJobs.getState().start(t("job.demo"), 60);
  try {
    const profile: UniversityProfile = {
      name: "الجامعة النموذجية",
      nameEn: "Model University",
      unit: "رئاسة الجامعة — قسم الأرشيف",
      president: "أ.د. علي حسين",
      address: "بغداد — الجادرية",
      phone: "+964 770 000 0000",
      email: "archive@model-university.example",
      website: "model-university.example",
      logo: null,
      incomingPrefix: "و/",
      outgoingPrefix: "ص/",
    };
    const deps: Department[] = DEPTS.map(([name, code, head, color], i) => ({ id: uid(), name, code, head, color, order: i }));
    const codeToId = new Map<string, string>();
    const cats: Category[] = CATS.map(([name, code, , retentionYears], i) => {
      const id = uid();
      codeToId.set(code, id);
      return { id, name, code, color: deps[i % deps.length].color, parentId: null, retentionYears, order: i };
    });
    CATS.forEach(([, , parent], i) => { if (parent) cats[i].parentId = codeToId.get(parent) ?? null; });

    await db.meta.setProfile(profile);
    await db.putMany("departments", deps);
    await db.putMany("categories", cats);

    const now = new Date();
    const counters: Record<string, number> = {};
    const docs: ArchiveDoc[] = [];
    for (let i = 0; i < 60; i++) {
      if (isCancelled(job.id)) break;
      const [kind, subject, catCode, tags] = rnd(SUBJECTS);
      const daysAgo = Math.floor(Math.pow(Math.random(), 1.6) * 360);
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
      const prefix = kind === "incoming" ? profile.incomingPrefix : kind === "outgoing" ? profile.outgoingPrefix : kind === "decision" ? "أ.ج/" : "";
      counters[kind] = (counters[kind] ?? 100) + 1 + Math.floor(Math.random() * 7);
      const open = kind === "incoming" && daysAgo < 45 && Math.random() < 0.6;
      const status: DocStatus = open ? (Math.random() < 0.5 ? "open" : "inProgress") : kind === "incoming" ? "done" : "archived";
      const due = open ? isoFromDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.floor(Math.random() * 20) - 8)) : null;
      const d = newDoc(kind, {
        number: `${prefix}${counters[kind]}`,
        date: isoFromDate(date),
        subject,
        summary: "نص تجريبي لخلاصة الكتاب يوضح المضمون والإجراء المطلوب من القسم المعني.",
        party: rnd(PARTIES),
        departmentId: rnd(deps).id,
        categoryId: codeToId.get(catCode) ?? null,
        tags,
        secrecy: Math.random() < 0.1 ? "confidential" : "normal",
        priority: Math.random() < 0.15 ? "urgent" : "normal",
        status,
        dueDate: due,
        location: { cabinet: String(1 + Math.floor(Math.random() * 4)), shelf: String(1 + Math.floor(Math.random() * 6)), box: `${date.getFullYear()}/${1 + Math.floor(Math.random() * 30)}` },
        starred: Math.random() < 0.08,
        createdAt: date.getTime(),
        updatedAt: date.getTime(),
        history: [{ at: date.getTime(), action: "created" }],
      });
      if (i < 14) {
        const blob = await letterImage(d, profile.name);
        if (blob) {
          const m: AttachmentMeta = { id: uid(), name: `${d.number.replace(/\//g, "-")}.png`, type: "image/png", size: blob.size, addedAt: Date.now() };
          await db.files.put(m.id, blob);
          d.attachments = [m];
        }
      }
      docs.push(d);
      useJobs.getState().progress(job.id, i + 1);
      if (i % 6 === 0) await sleep(30);
    }
    // Link a few replies to their incoming letters.
    const inc = docs.filter((d) => d.kind === "incoming");
    docs.filter((d) => d.kind === "outgoing").slice(0, 5).forEach((d, i) => inc[i] && (d.refs = [inc[i].id]));
    await db.putMany("docs", docs);
    await useData.getState().load();
    useOverlay.getState().set({
      celebrate: { title: t("settings.demoDone"), body: t("celebrate.body", { n: docs.length }), stats: [{ label: t("page.departments"), value: String(deps.length) }, { label: t("page.categories"), value: String(cats.length) }] },
    });
  } catch (e) {
    toast.error(String(e));
  } finally {
    useJobs.getState().finish(job.id);
  }
}
