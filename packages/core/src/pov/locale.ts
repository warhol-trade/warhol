// Roles follow the ten skill pairs in ascending order (0-1, 0-2, …, 3-4).
const roles: Record<string, string[]> = {
  "zh-Hant": ["動量交易員","執行交易員","風控優先的波段交易員","技術分析師","敘事交易主管","早期項目研究員","敘事研究主管","自動化交易主管","量化研究員","投資組合風險分析師"],
  ja: ["モメンタムトレーダー","執行トレーダー","リスク重視のスイングトレーダー","テクニカルアナリスト","テーマ投資責任者","初期プロジェクト調査員","テーマ調査責任者","自動売買責任者","クオンツアナリスト","ポートフォリオリスク分析担当"],
  ko: ["모멘텀 트레이더","주문 집행 트레이더","위험 관리형 스윙 트레이더","기술적 분석가","테마 트레이딩 팀장","초기 프로젝트 발굴 담당","테마 리서치 팀장","자동매매 팀장","퀀트 연구원","포트폴리오 위험 분석가"],
  es: ["Operador de impulso","Operador de ejecución","Operador de swing con control de riesgo","Analista técnico","Responsable de inversión temática","Analista de proyectos emergentes","Responsable de investigación temática","Responsable de operaciones automatizadas","Analista cuantitativo","Analista de riesgo de cartera"],
  pt: ["Trader de momentum","Trader de execução","Swing trader com foco em risco","Analista técnico","Líder de operações temáticas","Analista de projetos emergentes","Líder de pesquisa temática","Líder de operações automatizadas","Analista quantitativo","Analista de risco de carteira"],
  fr: ["Trader de momentum","Opérateur d’exécution","Swing trader axé sur le risque","Analyste technique","Responsable du trading thématique","Analyste de projets émergents","Responsable de recherche thématique","Responsable du trading automatisé","Analyste quantitatif","Analyste du risque de portefeuille"],
  de: ["Momentum-Trader","Ausführungshändler","Risikobewusster Swing-Trader","Technischer Analyst","Leitung Themenhandel","Scout für junge Projekte","Leitung Themenresearch","Leitung automatisierter Handel","Quantitativer Analyst","Portfoliorisikoanalyst"],
  ru: ["Импульсный трейдер","Трейдер по исполнению заявок","Свинг-трейдер с упором на риск","Технический аналитик","Руководитель тематической торговли","Аналитик ранних проектов","Руководитель тематических исследований","Руководитель автотрейдинга","Количественный аналитик","Аналитик портфельных рисков"],
  ar: ["متداول الزخم","متداول تنفيذ الأوامر","متداول تأرجح يركز على المخاطر","محلل فني","رئيس التداول الموضوعي","كشاف المشاريع الناشئة","رئيس البحوث الموضوعية","رئيس التداول الآلي","محلل كمي","محلل مخاطر المحافظ"],
  hi: ["मोमेंटम ट्रेडर","ऑर्डर निष्पादन ट्रेडर","जोखिम पर केंद्रित स्विंग ट्रेडर","तकनीकी विश्लेषक","थीम आधारित ट्रेडिंग प्रमुख","शुरुआती परियोजनाओं के खोजकर्ता","थीम आधारित शोध प्रमुख","ऑटोमेटेड ट्रेडिंग प्रमुख","मात्रात्मक शोध विश्लेषक","पोर्टफ़ोलियो जोखिम विश्लेषक"],
  tr: ["Momentum yatırımcısı","Emir yürütme uzmanı","Risk odaklı swing yatırımcısı","Teknik analist","Tematik işlem yöneticisi","Erken aşama proje araştırmacısı","Tematik araştırma yöneticisi","Otomatik işlem yöneticisi","Nicel araştırma analisti","Portföy risk analisti"],
  vi: ["Nhà giao dịch theo động lượng","Chuyên viên thực thi lệnh","Nhà giao dịch theo sóng chú trọng rủi ro","Chuyên viên phân tích kỹ thuật","Trưởng nhóm giao dịch theo chủ đề","Chuyên viên tìm kiếm dự án mới","Trưởng nhóm nghiên cứu chủ đề","Trưởng nhóm giao dịch tự động","Chuyên viên nghiên cứu định lượng","Chuyên viên phân tích rủi ro danh mục"],
  id: ["Trader momentum","Trader eksekusi","Swing trader berfokus risiko","Analis teknikal","Kepala perdagangan tematik","Pencari proyek tahap awal","Kepala riset tematik","Kepala perdagangan otomatis","Analis riset kuantitatif","Analis risiko portofolio"],
  th: ["เทรดเดอร์ตามโมเมนตัม","เทรดเดอร์ฝ่ายส่งคำสั่ง","สวิงเทรดเดอร์ที่เน้นคุมความเสี่ยง","นักวิเคราะห์ทางเทคนิค","หัวหน้าฝ่ายเทรดตามธีม","นักค้นหาโครงการระยะเริ่มต้น","หัวหน้าฝ่ายวิจัยตามธีม","หัวหน้าฝ่ายเทรดอัตโนมัติ","นักวิจัยเชิงปริมาณ","นักวิเคราะห์ความเสี่ยงพอร์ต"],
};
export function localizedRole(lang: string, pair: string, fallback: string) {
  const index = ["0-1","0-2","0-3","0-4","1-2","1-3","1-4","2-3","2-4","3-4"].indexOf(pair);
  return roles[lang]?.[index] ?? fallback;
}

export const ESTIMATE_LABEL: Record<string,string> = {
  en:"Estimate", zh:"估计", "zh-Hant":"估計", ja:"推定", ko:"추정", es:"Estimación", pt:"Estimativa", fr:"Estimation",
  de:"Schätzung", ru:"Оценка", ar:"تقدير", hi:"अनुमान", tr:"Tahmin", vi:"Ước tính", id:"Perkiraan", th:"ค่าประมาณ",
};
