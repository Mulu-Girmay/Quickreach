import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Droplets, Heart, Phone, Shield, Wind } from "lucide-react";
import { CitizenPageShell } from "../design/shells";
import { apiFetch } from "../lib/api";

const GUIDE = {
  en: {
    title: "First-aid guide",
    subtitle: "Simple steps to follow while you wait for emergency help.",
    categories: [
      { id: "bleeding", name: "Severe bleeding", icon: Droplets, video: "https://www.youtube-nocookie.com/embed/NxO5L4qMvJg", source: "https://www.redcross.org/take-a-class/resources/learn-first-aid/bleeding-life-threatening-external", steps: ["Call the official emergency number if bleeding is severe.", "Press firmly on the wound with a clean cloth or dressing.", "Keep steady pressure until help arrives. If blood comes through, place another cloth on top without removing the first."] },
      { id: "cpr", name: "Unresponsive person", icon: Heart, video: "https://www.youtube-nocookie.com/embed/-NodDRTsV88", source: "https://www.redcross.org/take-a-class/resources/learn-first-aid/unresponsive-and-breathing-person", steps: ["Check whether the person responds and is breathing normally.", "Ask someone to call emergency services and find an AED if available.", "If the person is not breathing normally, begin chest compressions if you can and follow the emergency call-taker's instructions."] },
      { id: "breathing", name: "Breathing difficulty", icon: Wind, source: "https://www.redcross.org/take-a-class/resources/learn-first-aid/respiratory-distress-trouble-breathing", steps: ["Call emergency services for severe or sudden breathing difficulty.", "Help the person sit in a comfortable position and loosen tight clothing.", "Stay with them, monitor their breathing, and follow instructions from the call-taker."] },
    ],
  },
  am: {
    title: "የመጀመሪያ እርዳታ መመሪያ",
    subtitle: "እርዳታ እስኪደርስ ድረስ የሚከተሉ ቀላል መመሪያዎች።",
    categories: [
      { id: "bleeding", name: "ከባድ የደም መፍሰስ", icon: Droplets, video: "https://www.youtube-nocookie.com/embed/NxO5L4qMvJg", source: "https://www.redcross.org/take-a-class/resources/learn-first-aid/bleeding-life-threatening-external", steps: ["ደሙ በጣም ከፍተኛ ከሆነ የአካባቢዎን የአደጋ ጊዜ ቁጥር ይደውሉ።", "ንጹህ ጨርቅ ወይም ፋሻ በቁስሉ ላይ አጥብቀው ይጫኑ።", "እርዳታ እስኪደርስ ድረስ ጫናውን ይቀጥሉ። ጨርቁ ከተረጠበ አያንሱት፤ ሌላ ጨርቅ በላዩ ይጨምሩ።"] },
      { id: "cpr", name: "ምላሽ የማይሰጥ ሰው", icon: Heart, video: "https://www.youtube-nocookie.com/embed/-NodDRTsV88", source: "https://www.redcross.org/take-a-class/resources/learn-first-aid/unresponsive-and-breathing-person", steps: ["ሰውየው ምላሽ እንደሚሰጥ እና በመደበኛው መንገድ እንደሚተነፍስ ያረጋግጡ።", "ሌላ ሰው የአደጋ ጊዜ እርዳታ እንዲጠራ እና AED እንዲያመጣ ይጠይቁ።", "በመደበኛው መንገድ ካልተነፈሰ ከቻሉ የደረት ግፊት ይጀምሩ፤ የስልክ አስተናጋጁን መመሪያ ይከተሉ።"] },
      { id: "breathing", name: "የመተንፈስ ችግር", icon: Wind, source: "https://www.redcross.org/take-a-class/resources/learn-first-aid/respiratory-distress-trouble-breathing", steps: ["ከባድ ወይም ድንገተኛ የመተንፈስ ችግር ካለ የአደጋ ጊዜ እርዳታ ይጥሩ።", "ሰውየውን በሚመቸው ቦታ እንዲቀመጥ ያግዙት።", "ከእሱ ጋር ይቆዩ፣ አተነፋፈሱን ይከታተሉ፣ የስልክ አስተናጋጁንም መመሪያ ይከተሉ።"] },
    ],
  },
};

export const FirstAidPage = () => {
  const [lang, setLang] = useState("am");
  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState(params.get("category") || "bleeding");
  const [numbers, setNumbers] = useState({});
  const content = GUIDE[lang];
  const selected = useMemo(() => content.categories.find((category) => category.id === selectedId) || content.categories[0], [content, selectedId]);
  const HealthIcon = selected.icon;

  useEffect(() => {
    apiFetch("/api/settings/public", { auth: false }).then((settings) => setNumbers(settings.official_numbers || {})).catch(() => setNumbers({}));
  }, []);

  const officialPhone = numbers.health || numbers.general;
  const officialLinks = Object.entries(numbers).filter(([, phone]) => phone).map(([label, phone]) => ({ label, phone }));

  return <CitizenPageShell title="First-aid guide">
    <div className="mx-auto max-w-6xl px-4 py-5 pb-24 sm:px-6 lg:py-8">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><div className="mb-2 flex items-center gap-2 text-xs font-semibold text-accent"><Shield size={16} />QuickReach help</div><h1 className="text-2xl font-bold sm:text-3xl">{content.title}</h1><p className="mt-1 text-sm text-muted">{content.subtitle}</p></div><button type="button" onClick={() => setLang((current) => current === "en" ? "am" : "en")} className="min-h-10 rounded-lg border border-border bg-page px-3 text-xs font-semibold">{lang === "en" ? "አማርኛ" : "English"}</button></header>
      <div className="grid gap-4 md:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="First-aid topics" className="flex gap-2 overflow-x-auto pb-1 md:grid md:content-start md:gap-1 md:overflow-visible md:rounded-xl md:border md:border-border md:bg-page md:p-2">
          {content.categories.map((category) => { const Icon = category.icon; return <button type="button" key={category.id} onClick={() => setSelectedId(category.id)} aria-current={category.id === selectedId ? "page" : undefined} className={`flex min-h-11 min-w-max items-center gap-2 rounded-lg border px-3 text-left text-xs font-semibold md:min-w-0 md:border-0 ${category.id === selectedId ? "border-accent bg-[var(--color-icon-accent-bg)] text-accent md:bg-accent md:text-white" : "border-border bg-page text-foreground hover:bg-surface"}`}><Icon size={16} /><span>{category.name}</span><ChevronRight size={14} className="ml-auto hidden md:block" /></button>; })}
        </nav>
        <article className="min-w-0 rounded-xl border border-border bg-page p-4 sm:p-6">
          <div className="mb-4 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-lg bg-[var(--color-danger-bg)] text-alert"><HealthIcon size={20} /></span><div><h2 className="text-lg font-bold">{selected.name}</h2><p className="text-xs text-muted">Follow these steps while emergency help is on the way.</p></div></div>
          {selected.video && <div className="mb-5 aspect-video overflow-hidden rounded-lg bg-surface"><iframe src={selected.video} title={`${selected.name} first-aid video`} className="h-full w-full" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen /></div>}
          <h3 className="mb-3 text-sm font-bold">What to do</h3><ol className="space-y-3">{selected.steps.map((step, index) => <li key={`${selected.id}-${index}`} className="flex gap-3 rounded-lg border border-border bg-surface p-3 text-sm leading-6"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-white">{index + 1}</span><span>{step}</span></li>)}</ol>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">{officialPhone ? <a href={`tel:${officialPhone}`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-alert px-4 text-sm font-bold text-white"><Phone size={16} />Call emergency number · {officialPhone}</a> : <Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-alert px-4 text-sm font-bold text-white">Send an emergency alert</Link>}<Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold">Return to QuickReach</Link></div>
          <p className="mt-4 text-xs text-muted">This guide is general information. Follow instructions from your local emergency call-taker. <a href={selected.source} target="_blank" rel="noreferrer" className="font-semibold text-accent underline">American Red Cross first-aid guidance</a>.</p>
        </article>
      </div>
    </div>
  </CitizenPageShell>;
};
