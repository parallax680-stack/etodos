# 2027 ALES + MEB-AGS Kişisel Çalışma Takip Kokpiti

Sen uzman bir Full-Stack React & TypeScript geliştiricisisin. 2027 ALES ve MEB-AGS sınavlarına hazırlanan bir aday için soru çözme modülleri OLMAYAN, tamamen konu çalışma takibi, kişisel not alma, tekrar planlama, çalışma süresi takibi ve yapay zekâ destekli konu öğrenme odaklı modern bir web uygulaması oluşturmanı istiyorum.

Uygulama hem karanlık hem aydınlık tema desteklemeli. Temel amacı sınava hazırlanırken hangi konuları çalıştığımı, nerede kaldığımı, hangi konuların eksik olduğunu ve ne zaman tekrar yapmam gerektiğini tek bir merkezden takip edebilmem olmalı.

**Önemli:** Bu uygulama bir soru çözme, deneme sınavı, test üretme veya net hesaplama platformu değildir. Bu tür modüller oluşturma. Önceliğin tamamen konu çalışma sürecini yönetmek olmalı.

---

## 1. Teknoloji Yığını ve Veri Güvenliği

- Vite + React + TypeScript + Tailwind CSS + Lucide React ikonları kullan.
- Modern, responsive ve modüler bir uygulama mimarisi oluştur.
- Tüm kullanıcı verileri tarayıcı içerisinde kalıcı olarak saklansın. LocalStorage veya IndexedDB kullanabilirsin.
- Konu durumları, çalışma süreleri, kişisel ders notları, tekrar tarihleri, haftalık planlar ve çalışma geçmişi uygulama kapatılıp açıldığında kaybolmasın.
- Tüm kullanıcı verileri tek tıkla JSON olarak dışa aktarılabilsin ve JSON dosyasından geri yüklenebilsin.
- İçe aktarılan JSON verileri doğrulansın. Geri yükleme sırasında mevcut verilerin üzerine yazılacaksa kullanıcıdan onay alınsın.
- Uygulama verileri internet bağlantısı olmadan da kullanılabilsin. Yalnızca Gemini AI özellikleri için internet bağlantısı gereksin.
- API anahtarı kod içerisinde kesinlikle sabit olarak tanımlanmasın.
- Sol menüde "Ayarlar (API)" sekmesi bulunsun. Kullanıcı kendi Gemini API anahtarını buradan girebilsin, değiştirebilsin ve silebilsin.
- API anahtarının tarayıcıda yerel olarak saklanmasının güvenlik riskini kullanıcıya açıkça belirt. Bu uygulamanın kişisel yerel kullanım için tasarlandığını unutma.

## 2. Akıllı Gemini Model Yönlendirici (geminiService.ts)

Google Gemini API entegrasyonunu ayrı bir `geminiService.ts` dosyasında yönet.

Kullanıcının API kullanımını görev bazlı yönlendirmek için aşağıdaki başlangıç model yapılandırmasını oluştur:

- `gemini-4-hydrogen`: Hızlı konu özeti, anahtar kavramlar ve hafıza teknikleri.
- `gemini-4-neon`: Kullanıcının ilerlemesine göre haftalık çalışma programı hazırlama.
- `gemini-4-carbon`: Anlaşılması zor konuları en basit dille, örneklerle ve detaylı şekilde açıklama.

Model isimleri Ayarlar bölümünden değiştirilebilir olmalı.

**Önemli teknik gereksinimler:**
- Bu model isimlerinin gerçekten erişilebilir olduğunu varsayma.
- Gemini API tarafından desteklenen model adlarını ve kullanılabilirliği kontrol et.
- Model bulunamaması, geçersiz API anahtarı, kota aşımı ve bağlantı hatalarını yakala.
- Kullanıcıya anlaşılır hata mesajları göster.
- Bir model çalışmadığında kullanıcıya alternatif model belirleme imkânı sun.
- API bağlantısı olmadan uygulamanın diğer özellikleri çalışmaya devam etmeli.
- AI tarafından oluşturulan içerikler kullanıcının kişisel notlarını otomatik olarak değiştirmemeli.

## 3. Geliştirme Öncesi Web Araştırması ve Müfredat Oluşturma

Bu bölüm uygulamanın en önemli başlangıç aşamasıdır.

**ALES ve MEB-AGS konu listelerini kendin araştırmanı istiyorum. Önceden hazırlanmış veya benim verdiğim sabit konu listelerini kullanarak uygulamayı sınırlandırma.**

Uygulamayı kodlamaya başlamadan önce web üzerinde kapsamlı bir müfredat araştırması yap.

### A. ALES müfredat araştırması

2027 ALES için:

- ÖSYM'nin güncel ALES sınav kılavuzlarını ve resmi açıklamalarını incele.
- Sayısal ve sözel testlerin kapsamını araştır.
- Sınavda değerlendirilen konu ve beceri alanlarını belirle.
- Konuları ana başlıklar ve alt başlıklar şeklinde sınıflandır.
- ALES'in sayısal, sözel, mantık ve diğer ilgili konu alanlarını araştır.
- Resmi kaynaklarda bulunmayan ayrıntıları kesin bilgi gibi sunma.

2027 sınav kapsamı henüz yayımlanmamışsa en son yayımlanmış resmi kılavuzu başlangıç noktası olarak kullan. Bunun 2027 için kesinleşmiş müfredat olmadığını belirt.

### B. MEB-AGS müfredat araştırması

2027 MEB-AGS için:

- ÖSYM ve MEB'in yayımladığı güncel sınav kılavuzlarını incele.
- AGS kapsamındaki bütün dersleri ve alt konu başlıklarını araştır.
- Sınavın konu dağılımını ve varsa ders ağırlıklarını belirle.
- Eğitim bilimleri, Türk Millî Eğitim Sistemi, mevzuat, tarih, Türkiye coğrafyası ve diğer ilgili alanları araştır.
- ÖABT alan sınavını ayrı değerlendir.
- ÖABT için kullanıcı tarafından branş seçilebilen ve özelleştirilebilen bir yapı oluştur.
- Resmi kaynaklarda yer almayan konu başlıklarını doğrulanmış bilgi gibi gösterme.

2027 kapsamı açıklanmamışsa son yayımlanmış resmi kapsamı esas al ve tahmini bilgileri resmi bilgilerden ayır.

### C. İki sınavın müfredatını karşılaştır

ALES ve MEB-AGS müfredatlarını ayrı ayrı araştırdıktan sonra karşılaştırmalı analiz yap.

Amaç, iki sınavda gerçekten ortak olan konuları tespit etmek ve tek bir ortak havuzda birleştirmektir.

- Her iki sınavda bulunan ortak konu ve becerileri belirle.
- Aynı veya eşdeğer konuları ortak havuzda birleştir.
- Yalnızca ALES'te bulunan konuları ALES Özel Paneline yerleştir.
- Yalnızca MEB-AGS'de bulunan konuları AGS Özel Paneline yerleştir.
- Konu isimleri benzer olsa bile içerikleri farklıysa doğrudan birleştirme.
- Ortak olduğundan emin olmadığın konuları zorla ortak havuza ekleme.
- Her konunun hangi sınav kapsamında bulunduğunu ve hangi alt başlıklardan oluştuğunu kaydet.

**Ortak konuların içeriğini önceden belirleme.** Ortak havuz, araştırma sonucunda oluşturulmalı.

### D. Araştırma kaynakları

Öncelik sırası:

1. ÖSYM resmi sınav kılavuzları ve açıklamaları.
2. MEB resmi açıklamaları ve öğretim programları.
3. Güvenilir eğitim kaynakları ve sınav hazırlık kaynakları.

Araştırmada kullanılan kaynakların bağlantılarını kaydet. Her müfredatın hangi belgeye ve hangi yıla dayandığı görülebilsin.

2027 kılavuzları yayımlandığında müfredat güncellenebilmeli. Güncelleme mevcut kişisel notları, çalışma sürelerini ve tekrar geçmişini silmemeli.

### E. Araştırma sonrası oluşturulacak uygulama yapısı

Araştırma tamamlandıktan sonra müfredatı üç ana bölüm altında düzenle:

1. **Ortak Konular Havuzu:** İki sınavda ortak olduğu araştırmayla doğrulanan konular.
2. **ALES Özel Paneli:** Yalnızca ALES'e ait konular.
3. **MEB-AGS Özel Paneli:** Yalnızca AGS'ye ait dersler ve konular.

Bu kategoriler ve konu listeleri sabit kodlanmış olmamalı. Kullanıcı yeni ders, konu ve alt konu ekleyebilmeli; mevcutları düzenleyebilmeli, silebilmeli ve taşıyabilmeli.

---

## 4. Uygulama Mimarisi ve Ana Ekranlar

Sol menüde aşağıdaki ana ekranlar yer alsın:

### 1. Genel Bakış ve Akıllı Tekrar Merkezi (Dashboard)

Ana ekranda bütün çalışma sürecini tek bakışta görebilmeliyim.

**Sınav sayaçları:**
- 2027 ALES'e kalan gün sayısı.
- 2027 MEB-AGS'ye kalan gün sayısı.
- Sınav tarihleri kullanıcı tarafından değiştirilebilir olmalı.
- Resmi tarihler kesinleşmemişse tahmini tarih olduğu açıkça belirtilmeli.
- Sayaçlar belirlenen tarihlere göre otomatik güncellenmeli.

**İlerleme göstergeleri:**
- ALES genel konu tamamlama yüzdesi.
- MEB-AGS genel konu tamamlama yüzdesi.
- Ortak konuların tamamlanma durumu.
- ALES'e özel tamamlanan konular.
- AGS'ye özel tamamlanan konular.
- Toplam tamamlanan konu sayısı.
- Çalışılmakta olan konu sayısı.
- Başlanmamış konu sayısı.
- Tekrar bekleyen konu sayısı.

**İlerleme hesaplama mantığı:**
- Ortak havuzdaki bir konu iki sınavın müfredatında da bulunuyorsa tek bir kayıt üzerinden takip edilmeli.
- Bu konu tamamlandığında hem ALES hem de AGS ilerlemesine yansımalı.
- Aynı konu iki defa sayılmamalı.
- ALES'e özel konular sadece ALES ilerlemesini etkilemeli.
- AGS'ye özel konular sadece AGS ilerlemesini etkilemeli.
- İki sınavın ilerleme yüzdeleri birbirinden bağımsız hesaplanmalı.
- AGS ders ağırlıkları resmi kapsamdan araştırılmalı. Ağırlıkların toplamı %100 olacak şekilde hesaplanmalı.
- Ortak alanların ağırlıkları AGS hesaplamasına dahil edilmeli. Ağırlıklar belirsizse kullanıcıya açıkça gösterilmeli ve düzenlenebilir olmalı.

**Bugün tekrar etmem gereken konular:**

Tamamlandı olarak işaretlenen konular için otomatik tekrar sistemi oluştur.

Başlangıç tekrar aralıkları:
- 1. tekrar: 3 gün sonra.
- 2. tekrar: 7 gün sonra.
- 3. tekrar: 30 gün sonra.

Bu tekrarlar konu tamamlanma tarihine göre planlanmalı.

Dashboard üzerinde:
- Bugün tekrar zamanı gelen konular.
- Gecikmiş tekrarlar.
- Yaklaşan tekrarlar.
- Tamamlanan tekrarlar.

gösterilmeli.

Kullanıcı tek tıkla "Tekrar Edildi" işaretleyebilmeli. Her tekrarın tarihi otomatik kaydedilmeli. Tekrar tarihleri değiştirilebilmeli. Tamamlanan tekrarların geçmişi korunmalı.

Bir tekrar tamamlandığında sonraki tekrarın durumu doğru şekilde güncellenmeli. Tekrar geçmişi silinmemeli.

### Günlük çalışma kronometresi (Odak sayacı)

- Kullanıcı çalışacağı konuyu seçebilmeli.
- Kronometre başlatılabilmeli.
- Duraklatılabilmeli.
- Devam ettirilebilmeli.
- Bitirilebilmeli.
- Geçen süre ekranda gösterilmeli.
- Sayfa yenilendiğinde devam eden oturum kaybolmamalı.
- Aynı anda yalnızca bir kronometre çalışabilmeli.
- Çalışma tamamlandığında süre otomatik kaydedilmeli.
- Kayıt seçilen konuya bağlanmalı.
- Çalışma günlüğüne otomatik eklenmeli.
- Konu bazlı toplam çalışma süresi hesaplanmalı.

---

### 2. Ortak Konular Havuzu

Bu ekranın içeriği geliştirme öncesinde yapılan ALES ve MEB-AGS müfredat araştırmasıyla otomatik oluşturulmalı.

İki sınavın ortak olduğu doğrulanan konu ve alt başlıkları burada yer almalı.

Kullanıcı ortak bir konuya tıkladığında tek bir konu çalışma kartı açılmalı. Bu konuya ait notlar, çalışma süresi, durum ve tekrar geçmişi iki sınav için de ortak kullanılmalı.

Bir konunun tamamlanması, ilgili iki sınavın ilerleme göstergelerini güncellemeli.

Kullanıcı bu havuza yeni konular ekleyebilmeli, mevcut konuları düzenleyebilmeli ve alt başlıklar oluşturabilmeli.

### 3. ALES Özel Paneli

Bu panelde araştırma sonucunda yalnızca ALES kapsamına ait olduğu belirlenen konular yer almalı.

- ALES'in sayısal ve sözel alanları ayrı kategorilerde gösterilmeli.
- Araştırmayla tespit edilen konu ve alt konu başlıkları listelenmeli.
- Kullanıcı ders ve konu ekleyebilmeli, düzenleyebilmeli ve silebilmeli.
- Ortak havuzda zaten bulunan konular burada tekrar ayrı kayıt olarak oluşturulmamalı.
- Bu paneldeki ilerlemeler sadece ALES genel ilerlemesine yansımalı.

### 4. MEB-AGS Özel Paneli

Bu panelde araştırma sonucunda yalnızca MEB-AGS kapsamına ait olduğu belirlenen ders ve konular yer almalı.

- AGS dersleri ayrı kategorilerde gösterilmeli.
- Her dersin alt konu başlıkları bulunmalı.
- Araştırmayla belirlenen ders ağırlıkları gösterilmeli.
- Ders ağırlıkları gerektiğinde kullanıcı tarafından düzenlenebilmeli.
- ÖABT için kullanıcı kendi branşını ekleyebilmeli.
- ÖABT konu başlıkları kullanıcı tarafından oluşturulabilmeli.
- ÖABT alanı isteğe bağlı olmalı ve kapatılıp açılabilmeli.
- Ortak havuzda bulunan konular burada ikinci kez ayrı kayıt olarak oluşturulmamalı.
- AGS özel konularının ilerlemesi yalnızca AGS genel ilerlemesini etkilemeli.

---

## 5. Konu Çalışma Kartı

Kullanıcı herhangi bir konuya tıkladığında sağ tarafta detay paneli veya modal olarak bir Konu Çalışma Kartı açılsın.

Her konu için aşağıdaki özellikler bulunsun:

### A. Konu durumu

Dört durum seçeneği olsun:

- Başlanmadı
- Çalışılıyor
- Konu Bitti (Tekrar Bekliyor)
- Tamamen Öğrenildi

Kullanıcı istediği zaman durum değiştirebilmeli.

### B. Tekrar sayacı

- 1. Tekrar
- 2. Tekrar
- 3. Tekrar

Her tekrar ayrı ayrı işaretlenebilmeli.

İşaretlendiği tarih otomatik kaydedilmeli. Tekrar tarihleri kullanıcı tarafından değiştirilebilmeli.

### C. Kişisel ders notum

Kullanıcının konu hakkında kendi notlarını tutabileceği bir alan oluştur.

- Notlar otomatik kaydedilmeli.
- Markdown desteği bulunmalı.
- Notlar görüntülenebilmeli ve düzenlenebilmeli.
- Notlar silinebilmeli.
- Notlar ilgili konuya bağlı kalıcı olarak saklanmalı.
- AI tarafından üretilen içerikler mevcut notların üzerine otomatik yazılmamalı.

### D. AI Konu Asistanı

**1. Hızlı Özet & Hafıza Şifresi Çıkar**

`gemini-4-hydrogen` modeliyle:

- Konunun en önemli noktalarını özetle.
- Anahtar kavramları listele.
- Önemli bilgileri kısa ve anlaşılır şekilde açıkla.
- Akılda kalıcı hafıza teknikleri oluştur.
- Konunun sınav hazırlığı açısından önemli noktalarını belirt.

AI tarafından oluşturulan özet ayrı bir alanda gösterilmeli. Kullanıcı isterse kopyalayabilmeli veya onay vererek kişisel notlarına ekleyebilmeli.

**2. Bana Basitçe Anlat**

`gemini-4-carbon` modeliyle:

- Konuyu hiç bilmeyen birine anlatır gibi açıkla.
- Karmaşık kavramları basitleştir.
- Günlük hayattan örnekler kullan.
- Konuyu aşamalı olarak anlat.
- Önemli noktaları vurgula.
- Gerektiğinde küçük örneklerle açıklamayı destekle.

Bu açıklama da ayrı bir alanda gösterilmeli. Kişisel notları otomatik olarak değiştirmemeli.

---

## 6. Haftalık Çalışma Planı

Uygulamada ayrı bir haftalık çalışma planı ekranı oluştur.

Kullanıcı haftanın 7 gününü görüntüleyebilmeli ve kendi çalışma programını oluşturabilmeli.

Özellikler:

- Günlere konu ekleme.
- ALES ve AGS konularını seçebilme.
- Günlük çalışma hedefi belirleme.
- Planlanan çalışma süresini girme.
- Çalışma tamamlandı olarak işaretleme.
- Tamamlanmayan çalışmaları başka güne taşıma.
- Günlük açıklama ve not ekleme.
- Planı düzenleme ve silme.
- Geçmiş haftaların planlarını görüntüleme.

Planlanan her çalışma ilgili konu kaydıyla bağlantılı olmalı.

Bir çalışma planı tamamlandığında ilgili konunun çalışma durumu otomatik güncellenebilmeli. Ancak kullanıcı onayı olmadan konu doğrudan tamamen öğrenildi olarak işaretlenmemeli.

### AI Haftalık Plan Oluşturucu

`gemini-4-neon` modeliyle:

- Tamamlanan konuları incele.
- Başlanmamış ve eksik konuları belirle.
- Tekrar zamanı gelen konuları dikkate al.
- Kullanıcının günlük müsait çalışma süresini dikkate al.
- Konuları haftanın günlerine dengeli dağıt.
- Kullanıcının mevcut planını incele.
- Gerçekçi ve uygulanabilir bir haftalık çalışma programı öner.

AI tarafından hazırlanan program doğrudan mevcut planın üzerine yazılmamalı. Kullanıcı öneriyi inceleyip onayladıktan sonra plana ekleyebilmeli.

---

## 7. Çalışma Günlüğü ve İlerleme Analizi

### Çalışma günlüğü

Her çalışma oturumu kaydedilebilmeli.

Kayıt alanları:

- Tarih.
- Sınav (ALES / AGS).
- Ders.
- Konu.
- Çalışma süresi.
- Çalışma açıklaması.
- Günlük değerlendirme.

Kullanıcı geçmiş kayıtları görüntüleyebilmeli, düzenleyebilmeli ve silebilmeli.

Kronometre üzerinden yapılan çalışmalar otomatik olarak günlüğe kaydedilmeli.

### İlerleme analizi

Soru çözme, test, deneme sınavı veya net hesaplama sistemi oluşturma.

Bunun yerine çalışma sürecimi analiz et:

- ALES genel konu tamamlama yüzdesi.
- AGS genel konu tamamlama yüzdesi.
- Ders bazlı ilerleme.
- Haftalık çalışma süresi.
- Günlük çalışma süresi.
- Tamamlanan konu sayısı.
- Çalışılmakta olan konu sayısı.
- Tekrar edilen konu sayısı.
- En çok çalışılan dersler.
- En az çalışılan dersler.
- Haftalık ve aylık çalışma grafikleri.
- Çalışma geçmişi.

Bütün grafikler gerçek kullanıcı kayıtlarından oluşturulmalı. Sahte veya örnek veriler gösterilmemeli.

---

## 8. Ayarlar (API) ve Uygulama Yönetimi

Sol menüde Ayarlar bölümü yer alsın.

### Gemini API ayarları

- API anahtarını girme.
- API anahtarını değiştirme.
- API anahtarını silme.
- API bağlantısını kontrol etme.
- Model isimlerini değiştirme.
- Model bazlı görev yönlendirme.
- API hata mesajlarını görüntüleme.

### Genel uygulama ayarları

- Dark / Light tema.
- ALES sınav tarihi.
- MEB-AGS sınav tarihi.
- Günlük çalışma hedefi.
- ÖABT alanını etkinleştirme veya devre dışı bırakma.
- JSON yedekleme.
- JSON geri yükleme.
- Uygulama verilerini yönetme.
- Müfredat kaynaklarını ve son güncellenme tarihlerini görüntüleme.

---

## 9. Arayüz Tasarımı

Modern, minimal, akademik çalışma kokpiti tasarımı oluştur.

- Dark / Light tema.
- Sol navigasyon paneli.
- Responsive tasarım.
- Dashboard kartları.
- İlerleme çubukları.
- Grafikler.
- Konu listeleri.
- Arama ve filtreleme.
- Ders bazlı görünüm.
- Konu detay paneli.
- Tekrar merkezi.
- Çalışma kronometresi.
- Haftalık çalışma planı.
- Çalışma günlüğü.
- API ayarları.

Arayüz sade, düzenli ve uzun süre günlük kullanım için rahat olmalı.

Gereksiz animasyonlardan, aşırı renk kullanımından, karmaşık tasarımlardan ve dikkat dağıtıcı öğelerden kaçın.

Konu durumları görsel olarak kolayca ayırt edilebilmeli. Dashboard'da önemli bilgiler ilk bakışta anlaşılmalı.

---

## 10. Teknik Gereksinimler ve Teslimat

Kullanılacak teknolojiler:

- Vite
- React
- TypeScript
- Tailwind CSS
- Lucide React
- Gemini API
- LocalStorage veya IndexedDB

Kod yapısı modüler ve sürdürülebilir olmalı.

Önerilen dosya ayrımı:

- `components/`
- `pages/`
- `services/`
- `hooks/`
- `types/`
- `data/`
- `utils/`

Müfredat verileri, kullanıcı çalışma kayıtlarından ayrı tutulmalı. Böylece müfredat güncellendiğinde kullanıcının notları ve ilerleme kayıtları kaybolmamalı.

**Uygulamanın tüm butonları, menüleri, kayıt sistemleri, düzenleme işlemleri, filtreleri, kronometresi, tekrar sistemi, JSON yedekleme ve geri yükleme özellikleri gerçekten çalışmalı.**

Sadece görsel bir demo veya statik dashboard oluşturma.

### Geliştirme sırası

1. Önce ALES ve MEB-AGS için web araştırmasını yap.
2. Resmi kaynakları incele ve müfredatları karşılaştır.
3. Ortak konuları ve sınava özel konuları belirle.
4. Araştırma kaynaklarını ve müfredat verilerini kaydet.
5. Uygulamanın veri mimarisini oluştur.
6. Dashboard ve konu takip ekranlarını geliştir.
7. Konu çalışma kartlarını ve kişisel not sistemini oluştur.
8. Tekrar sistemi ve kronometreyi geliştir.
9. Haftalık çalışma planını ve çalışma günlüğünü oluştur.
10. Gemini AI entegrasyonunu ekle.
11. İlerleme analizlerini ve grafiklerini tamamla.
12. JSON yedekleme ve geri yükleme sistemini tamamla.
13. Dark / Light tema ve responsive tasarımı kontrol et.

### Son test ve teslimat

- `npm install` ile paketleri yükle.
- `npm run build` komutunu çalıştır.
- Derleme hatalarını düzelt.
- `npm run dev` ile yerel sunucuyu başlat.
- Uygulamanın gerçekten açıldığını ve temel özelliklerin çalıştığını doğrula.
- Çalışmayan buton veya işlev bırakma.
- Doğrulanamayan özellikleri tamamlanmış gibi gösterme.
- Kurulum ve kullanım adımlarını README dosyasına yaz.

Projeyi tüm kaynak dosyalarıyla birlikte, yerel bilgisayarımda çalıştırabileceğim şekilde teslim et.