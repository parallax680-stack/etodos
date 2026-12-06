/**
 * Generates genuine, multi-page PDF 1.4 binary blobs locally on-device using offscreen
 * HTML5 Canvas pages wrapped as JPEG XObjects. This guarantees crisp Turkish characters,
 * diagrams, boxes, 2-column A-E question layouts, and answer keys for immediate offline
 * study and testing without external downloads.
 */

interface InvisibleTextItem {
  text: string;
  x: number; // canvas px left
  y: number; // canvas px baseline
  size: number; // canvas px font size
}

interface PageSpec {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, addText: (item: InvisibleTextItem) => void) => void;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toPdfAscii(text: string): string {
  return text
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'U')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'O')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'C')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildPdfFromJpegPages(
  pages: Array<{
    jpeg: Uint8Array;
    width: number;
    height: number;
    textLayer: InvisibleTextItem[];
  }>
): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteLength += b.length;
  };

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLength += b.length;
  };

  const startObj = (objNum: number) => {
    offsets[objNum] = byteLength;
    pushStr(`${objNum} 0 obj\n`);
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog, Object 2: Pages, Object 3: Base Helvetica Font
  // Each page uses 3 objects: Page (4 + i*3), Image XObject (5 + i*3), Content Stream (6 + i*3)
  const pageObjNums: number[] = [];
  for (let i = 0; i < pages.length; i++) {
    pageObjNums.push(4 + i * 3);
  }

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);

  startObj(3);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  pages.forEach((p, idx) => {
    const pageObj = 4 + idx * 3;
    const imgObj = 5 + idx * 3;
    const contentObj = 6 + idx * 3;

    const ptW = Math.round(p.width * 0.5);
    const ptH = Math.round(p.height * 0.5);

    const textOps = p.textLayer
      .map((t) => {
        const px = Math.round(t.x * 0.5 * 10) / 10;
        const py = Math.round((ptH - t.y * 0.5) * 10) / 10;
        const fSize = Math.max(7, Math.round(t.size * 0.5));
        const safe = toPdfAscii(t.text);
        return `BT /F1 ${fSize} Tf 3 Tr 1 0 0 1 ${px} ${py} Tm (${safe}) Tj ET`;
      })
      .join('\n');

    const contentStream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n${textOps ? `${textOps}\n` : ''}`;

    startObj(pageObj);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`
    );

    startObj(imgObj);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`
    );
    pushBytes(p.jpeg);
    pushStr('\nendstream\nendobj\n');

    startObj(contentObj);
    pushStr(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);
  });

  const xrefOffset = byteLength;
  const totalObjs = 3 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= totalObjs; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

function renderSpecsToPdf(specs: PageSpec[]): Blob {
  const rendered: Array<{
    jpeg: Uint8Array;
    width: number;
    height: number;
    textLayer: InvisibleTextItem[];
  }> = [];
  for (const spec of specs) {
    const canvas = document.createElement('canvas');
    canvas.width = spec.width;
    canvas.height = spec.height;
    const ctx = canvas.getContext('2d');
    const textLayer: InvisibleTextItem[] = [];
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, spec.width, spec.height);
      spec.draw(ctx, spec.width, spec.height, (item) => textLayer.push(item));
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const b64 = dataUrl.split(',')[1] || '';
    rendered.push({
      jpeg: base64ToUint8Array(b64),
      width: spec.width,
      height: spec.height,
      textLayer,
    });
  }
  return buildPdfFromJpegPages(rendered);
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(' ');
  let line = '';
  let currY = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, currY);
      line = word;
      currY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, currY);
    currY += lineHeight;
  }
  return currY;
}

/**
 * Generates a realistic landscape "Konu Anlatımı" PDF (4 slides with diagrams & concept boxes).
 */
export function generateSampleTopicPdf(): Blob {
  const W = 1400;
  const H = 990;

  const drawSlideChrome = (ctx: CanvasRenderingContext2D, pageNum: number, section: string, title: string) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(42, 42, W - 84, H - 84);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, W - 84, H - 84);

    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(42, 42, W - 84, 14);

    ctx.fillStyle = '#475569';
    ctx.font = '600 22px sans-serif';
    ctx.fillText(section, 84, 108);

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 42px sans-serif';
    ctx.fillText(title, 84, 162);

    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(84, 186);
    ctx.lineTo(W - 84, 186);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px sans-serif';
    ctx.fillText(`TYT Matematik Konu Özeti  ·  Sayfa ${pageNum} / 4`, 84, H - 68);
  };

  const drawBox = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    heading: string,
    lines: string[],
    accent = '#1d4ed8',
    fill = '#f8fafc'
  ) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 8);

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 26px sans-serif';
    ctx.fillText(heading, x + 26, y + 48);

    ctx.fillStyle = '#334155';
    ctx.font = '400 22px sans-serif';
    let cy = y + 90;
    for (const ln of lines) {
      cy = drawWrappedText(ctx, ln, x + 26, cy, w - 52, 34) + 8;
    }
  };

  const specs: PageSpec[] = [
    {
      width: W,
      height: H,
      draw: (ctx) => {
        drawSlideChrome(ctx, 1, 'Ünite 1 · Temel Kavramlar', 'Sayı Kümeleri ve Bölünebilme Şeması');
        drawBox(ctx, 84, 224, 580, 290, 'Doğal ve Tam Sayılar', [
          '• Doğal Sayılar: N = {0, 1, 2, 3, ...}',
          '• Sayma Sayıları: N+ = {1, 2, 3, ...}',
          '• Tam Sayılar: Z = {..., -2, -1, 0, 1, 2, ...}',
          '• 0 (sıfır) işaretsiz çift tam sayıdır.',
        ]);
        drawBox(ctx, 710, 224, 606, 290, 'Rasyonel ve İrrasyonel Sayılar', [
          '• a, b ∈ Z ve b ≠ 0 olmak üzere a/b biçimindeki sayılardır.',
          '• Kök dışına tam çıkamayan sayılar (√2, √3, π) irrasyoneldir.',
          '• Gerçek Sayılar: R = Q ∪ Q\'',
        ], '#059669', '#f0fdf4');
        drawBox(ctx, 84, 550, 1232, 310, 'Hızlı Bölünebilme Kuralları (Kapatma Bandı ile Tekrar Et)', [
          '• 3 ile bölünebilme: Rakamları toplamı 3\'ün katı olmalıdır.',
          '• 4 ile bölünebilme: Son iki basamağı 00 veya 4\'ün katı olmalıdır.',
          '• 9 ile bölünebilme: Rakamları toplamı 9\'un katı olmalıdır.',
          '• 11 ile bölünebilme: Sağdan sola + - + - işaretleriyle toplam 0 veya 11\'in katı olmalıdır.',
        ], '#d97706', '#fffbeb');
      },
    },
    {
      width: W,
      height: H,
      draw: (ctx) => {
        drawSlideChrome(ctx, 2, 'Ünite 2 · Üslü ve Köklü İfadeler', 'Üslü Sayı Kuralları ve Temel Özellikler');
        drawBox(ctx, 84, 224, 590, 310, 'Çarpma ve Bölme Özeti', [
          '• Tabanlar aynıysa çarparken üsler toplanır: a^m · a^n = a^(m+n)',
          '• Tabanlar aynıysa bölerken üsler çıkarılır: a^m / a^n = a^(m-n)',
          '• Üssün üssü alınırken üsler çarpılır: (a^m)^n = a^(m·n)',
        ]);
        drawBox(ctx, 710, 224, 606, 310, 'Negatif ve Sıfır Üs Dikkat Noktaları', [
          '• a ≠ 0 için a^0 = 1 (ancak 0^0 belirsizdir).',
          '• Negatif üs sayıyı ters çevirir: a^(-n) = 1 / a^n',
          '• Parantez yoksa eksi işareti çift kuvvetten etkilenmez: -2^4 = -16, (-2)^4 = 16.',
        ], '#dc2626', '#fef2f2');
        drawBox(ctx, 84, 566, 1232, 290, 'Üslü Denklemler Çözüm Akışı', [
          '1. Tabanlar eşitlenebiliyorsa üsler eşitlenir (taban -1, 0, 1 hariç).',
          '2. Üsler eşit ve tek ise tabanlar birbirine eşittir.',
          '3. Üsler eşit ve çift ise tabanlar ya birbirine ya da zıt işaretlisine eşittir: |x| = |y|.',
        ]);
      },
    },
    {
      width: W,
      height: H,
      draw: (ctx) => {
        drawSlideChrome(ctx, 3, 'Ünite 3 · Problemler', 'Oran-Orantı ve Yüzde Problemleri');
        drawBox(ctx, 84, 224, 590, 300, 'Doğru ve Ters Orantı', [
          '• Doğru Orantı: y / x = k (bölüm sabittir, çapraz çarpım yapılır).',
          '• Ters Orantı: x · y = k (çarpım sabittir, düz çarpım yapılır).',
          '• Bileşik Orantı: Yapılan iş / (Diğer verilerin çarpımı) = sabit.',
        ]);
        drawBox(ctx, 710, 224, 606, 300, 'Yüzde ve Kâr-Zarar Pratikleri', [
          '• Bir sayının %20 fazlası = sayı × 1,20',
          '• Bir sayının %15 eksiği = sayı × 0,85',
          '• Maliyete 100x vererek kâr/zarar ve art arda indirimleri hızlıca kur.',
        ], '#059669', '#f0fdf4');
        drawBox(ctx, 84, 558, 1232, 300, 'Hız ve Hareket Formülleri', [
          '• Yol = Hız × Zaman (X = V · t)',
          '• Zıt yönlü karşılaşma süresi: t = Mesafe / (V1 + V2)',
          '• Aynı yönlü yetişme süresi: t = Mesafe / (V1 - V2)  (V1 > V2)',
          '• Ortalama Hız = Toplam Yol / Toplam Zaman',
        ]);
      },
    },
    {
      width: W,
      height: H,
      draw: (ctx) => {
        drawSlideChrome(ctx, 4, 'Ünite 4 · Fonksiyonlar', 'Fonksiyon Türleri ve Bileşke İşlemi');
        drawBox(ctx, 84, 224, 590, 620, 'Fonksiyon Olma Şartları ve Türler', [
          '1. Tanım kümesinde açıkta eleman kalmamalıdır.',
          '2. Tanım kümesindeki her eleman yalnızca bir görüntüye gitmelidir.',
          '• Birebir: Farklı elemanların görüntüleri farklıdır.',
          '• Örten: Değer kümesinde açıkta eleman kalmaz.',
          '• Birim Fonksiyon: I(x) = x',
          '• Sabit Fonksiyon: f(x) = c (x terimi bulunmaz).',
        ]);
        drawBox(ctx, 710, 224, 606, 620, 'Bileşke ve Ters Fonksiyon', [
          '• (f o g)(x) = f(g(x)) — önce içteki g(x) hesaplanır.',
          '• Bileşke işleminde değişme özelliği yoktur: f o g ≠ g o f.',
          '• Ters fonksiyon için f birebir ve örten olmalıdır.',
          '• f(a) = b  ⇔  f^(-1)(b) = a',
          '• (f o g)^(-1) = g^(-1) o f^(-1) (sıra ters döner!).',
          '• Doğrusal fonksiyon f(x) = ax + b için f^(-1)(x) = (x - b) / a.',
        ], '#1d4ed8', '#eff6ff');
      },
    },
  ];

  return renderSpecsToPdf(specs);
}

/**
 * Generates a realistic portrait 2-column "Soru Bankası" PDF (3 pages: 2 pages of 8 A-E questions + 1 final answer key page).
 */
export function generateSampleQuestionPdf(): Blob {
  const W = 1120;
  const H = 1584;

  const drawQuestion = (
    ctx: CanvasRenderingContext2D,
    addText: (item: InvisibleTextItem) => void,
    colX: number,
    startY: number,
    colW: number,
    qNum: number,
    stem: string,
    options: [string, string, string, string, string]
  ) => {
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 22px sans-serif';
    ctx.fillText(`${qNum}.`, colX, startY);
    addText({ text: `${qNum}.`, x: colX, y: startY, size: 22 });

    ctx.font = '400 20px sans-serif';
    const nextY = drawWrappedText(ctx, stem, colX + 34, startY, colW - 38, 30);
    addText({ text: stem, x: colX + 34, y: startY, size: 18 });

    const labels = ['A)', 'B)', 'C)', 'D)', 'E)'];
    ctx.font = '500 19px sans-serif';
    let oy = nextY + 12;
    options.forEach((opt, i) => {
      const fullOpt = `${labels[i]} ${opt}`;
      ctx.fillStyle = '#1e293b';
      ctx.fillText(fullOpt, colX + 34, oy);
      addText({ text: fullOpt, x: colX + 34, y: oy, size: 20 });
      oy += 32;
    });

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(colX, oy + 14);
    ctx.lineTo(colX + colW, oy + 14);
    ctx.stroke();
  };

  const drawBookChrome = (ctx: CanvasRenderingContext2D, pageNum: number, heading: string) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(48, 48, W - 96, 54);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px sans-serif';
    ctx.fillText(heading, 72, 83);
    ctx.font = '500 20px sans-serif';
    ctx.fillText(`Sayfa ${pageNum}`, W - 160, 83);

    // Center column divider for 2-column question book layout
    if (pageNum <= 2) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2, 126);
      ctx.lineTo(W / 2, H - 84);
      ctx.stroke();
    }

    ctx.fillStyle = '#64748b';
    ctx.font = '400 18px sans-serif';
    ctx.fillText('TYT Matematik Soru Bankası · Doğrudan A-E şıklarına tıklayarak çözebilirsiniz', 56, H - 40);
  };

  const specs: PageSpec[] = [
    {
      width: W,
      height: H,
      draw: (ctx, _w, _h, addText) => {
        drawBookChrome(ctx, 1, 'TEST 01 · Temel Kavramlar ve Üslü Sayılar');
        const colW = 472;
        drawQuestion(
          ctx, addText, 56, 168, colW, 1,
          'x ve y pozitif tam sayılar olmak üzere 3x + 4y = 38 eşitliğini sağlayan en büyük x değeri kaçtır?',
          ['6', '8', '10', '11', '12']
        );
        drawQuestion(
          ctx, addText, 56, 540, colW, 2,
          'Dört basamaklı 5A2B sayısı 4 ve 9 ile tam bölünebildiğine göre A + B toplamı en fazla kaç olabilir?',
          ['11', '13', '14', '16', '17']
        );
        drawQuestion(
          ctx, addText, 56, 920, colW, 3,
          '2^(x+1) + 2^x = 48 denklemini sağlayan x gerçek sayısı aşağıdakilerden hangisidir?',
          ['2', '3', '4', '5', '6']
        );
        drawQuestion(
          ctx, addText, 592, 168, colW, 4,
          'Bir sınıftaki öğrencilerin %40\'ı kızdır. Sınıfa 6 kız öğrenci daha katıldığında kızların oranı %50 olmaktadır. Başlangıçta sınıfta kaç öğrenci vardır?',
          ['20', '24', '30', '36', '40']
        );
        drawQuestion(
          ctx, addText, 592, 560, colW, 5,
          'f(x) = 3x - 5 fonksiyonu veriliyor. Buna göre f^(-1)(10) değeri kaçtır?',
          ['3', '4', '5', '6', '7']
        );
      },
    },
    {
      width: W,
      height: H,
      draw: (ctx, _w, _h, addText) => {
        drawBookChrome(ctx, 2, 'TEST 01 · Temel Kavramlar ve Üslü Sayılar (Devam)');
        const colW = 472;
        drawQuestion(
          ctx, addText, 56, 168, colW, 6,
          'Aralarında 360 km mesafe bulunan iki araç aynı anda birbirine doğru 50 km/sa ve 70 km/sa hızlarla hareket ediyor. Kaç saat sonra karşılaşırlar?',
          ['2', '3', '4', '4,5', '5']
        );
        drawQuestion(
          ctx, addText, 56, 550, colW, 7,
          'Ardışık üç tek tam sayının toplamı 81 olduğuna göre bu sayıların en büyüğü kaçtır?',
          ['25', '27', '29', '31', '33']
        );
        drawQuestion(
          ctx, addText, 56, 920, colW, 8,
          'Bir ürün maliyet fiyatının %25 fazlasına satılırken satış fiyatı üzerinden %20 indirim yapılıyor. Son durumdaki kâr-zarar durumu nedir?',
          ['%5 kâr', '%5 zarar', 'Ne kâr ne zarar', '%10 kâr', '%10 zarar']
        );
        drawQuestion(
          ctx, addText, 592, 168, colW, 9,
          '(3^4 · 9^2) / 27^2 işleminin sonucu aşağıdakilerden hangisidir?',
          ['3', '9', '27', '81', '243']
        );
        drawQuestion(
          ctx, addText, 592, 540, colW, 10,
          'f(x) = 2x + 1 ve g(x) = x - 3 olduğuna göre (f o g)(5) değeri kaçtır?',
          ['3', '5', '7', '9', '11']
        );
      },
    },
    {
      width: W,
      height: H,
      draw: (ctx, _w, _h, addText) => {
        drawBookChrome(ctx, 3, 'CEVAP ANAHTARI · Kitap Sonu');
        addText({ text: 'CEVAP ANAHTARI', x: 72, y: 110, size: 22 });
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(72, 160, W - 144, 340);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.strokeRect(72, 160, W - 144, 340);

        ctx.fillStyle = '#0f172a';
        ctx.font = '700 28px sans-serif';
        ctx.fillText('TEST 01 — Temel Kavramlar ve Üslü Sayılar', 108, 224);
        addText({ text: 'TEST 01 - Temel Kavramlar ve Uslu Sayilar', x: 108, y: 224, size: 24 });

        const keyPairs = [
          '1-C', '2-A', '3-C', '4-C', '5-C',
          '6-B', '7-C', '8-C', '9-B', '10-B',
        ];
        ctx.font = '700 28px monospace';
        keyPairs.forEach((pair, idx) => {
          const row = Math.floor(idx / 5);
          const col = idx % 5;
          const bx = 108 + col * 185;
          const by = 285 + row * 92;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bx, by, 155, 62);
          ctx.strokeStyle = '#94a3b8';
          ctx.strokeRect(bx, by, 155, 62);
          ctx.fillStyle = '#1d4ed8';
          ctx.fillText(pair, bx + 38, by + 40);
          addText({ text: pair, x: bx + 38, y: by + 40, size: 24 });
        });

        ctx.fillStyle = '#475569';
        ctx.font = '400 20px sans-serif';
        ctx.fillText('İpucu: Bu sayfayı "Anahtar Sayfası" olarak işaretleyip yan panelde klavyeden A-E tuşlarıyla hızlıca girebilirsiniz.', 72, 560);
      },
    },
  ];

  return renderSpecsToPdf(specs);
}
