# 2027 ALES + MEB-AGS Kişisel Çalışma Takip Kokpiti

2027 ALES ve MEB-AGS sınavlarına hazırlanan adaylar için **konu çalışma takibi, kişisel Markdown not alma, akıllı tekrar planlama (3-7-30 gün), odak kronometresi ve Gemini AI konu öğrenme asistanı** sunan yerel web uygulamasıdır. Soru çözme, test veya deneme modülü içermez.

## Kurulum ve Çalıştırma

```bash
npm install
npm run dev
```

Üretim derlemesi için:

```bash
npm run build
```

## Temel Özellikler

- **Üçlü Müfredat Yapısı (ÖSYM & MEB Resmî Kapsamına Dayalı):**
  - **Ortak Konular Havuzu:** Sözel Yetenek ve Temel Sayısal Yetenek (tek kayıttan yönetilir, iki sınava da yansır).
  - **ALES Özel Paneli:** İleri cebir, sayma/olasılık ve geometri.
  - **MEB-AGS Özel Paneli:** Eğitim Bilimleri (%37,5), Mevzuat (%10), Tarih (%7,5), Türkiye Coğrafyası (%7,5) + isteğe bağlı ÖABT alanı.
- **Genel Bakış & Akıllı Tekrar Merkezi:** 2027 ALES/1 (18 Nisan 2027) ve 2027 MEB-AGS (8 Mayıs 2027) sayaçları, bağımsız ve ağırlıklı ilerleme göstergeleri, 3-7-30 gün tekrar takibi ve sayfa yenilense bile korunan odak kronometresi.
- **Konu Çalışma Kartı:** 4 aşamalı durum, tekrar sayacı, otomatik kaydedilen Markdown notlar ve Gemini AI asistanı (`gemini-4-hydrogen` özet, `gemini-4-carbon` basit anlatım).
- **Haftalık Çalışma Planı & AI Koç:** 7 günlük planlama, görev taşıma ve `gemini-4-neon` ile haftalık program önerisi.
- **Çalışma Günlüğü & İlerleme Analizi:** Gerçek kayıtlardan oluşan haftalık/aylık grafikler.
- **Tam Yerel Kalıcılık & JSON Yedekleme:** Tüm veriler tarayıcı `localStorage` üzerinde saklanır; tek tıkla JSON dışa/içe aktarım yapılabilir.

## Güvenlik Notu

Gemini API anahtarı kod içinde sabit değildir; yalnızca kullanıcının kendi tarayıcısındaki `localStorage` alanında saklanır.
