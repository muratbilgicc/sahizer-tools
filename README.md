# YKS Net Studio

Import/export web uygulamasi. Kaynak SINIF DERS NETLERI.xlsx dosyasini yukleyin ve guncellenmis YKS Excel'ini disa aktarin.

- Excel okuma, eslestirme ve cikti uretme islemleri tarayicida yapilir.
- MF, TM, TYT sayfalarini okur; TURKCE, MATEMATIK, SOSYAL, FEN sayfalarini doldurur.
- Hedef 1. ve 2. deneme sutunlaridir.
- Hedef dosyadaki dolu hucreler (sayi, metin ve formuller dahil) aynen korunur. Yalnizca bos net hucreleri sinif, ders ve deneme anahtariyla kaynaktan tamamlanir.
- Kaynakta deger yoksa hedefe yazilmaz. Stiller, birlesik hucreler, satir/sutun olculeri, sayfa duzeni ve diger Excel bilesenleri yeniden olusturulmaz.
- Isterseniz kendi hedef .xlsx sablonunuzu yukleyebilirsiniz.
- Mevcut YKS dosyanizdaki degerleri ve bicimi korumak icin o dosyayi hedef olarak secin. Gomulu bos sablon kendi dosyanizin yerine gecmez.
- Gomulu sablon ogrenci netleri icermez.
- .xlsx 15 MB siniri. Backend gerekmez.

## Şube netlerini aktar

Sol menüden **LGS Şube Netlerini Aktar** veya **YKS Şube Netlerini Aktar** ekranını açın. **Mevcut dosyamı güncelle** ile önceki denemeleri koruyun veya **Boş şablonla başla** ile yeni bir takip dosyası oluşturun. Deneme satırını rapor kartından seçin. Birleşik YKS raporunda TYT ve AYT aynı hedef satıra aktarılır. **AYT için ayrı deneme satırı seç** ile iki oturum için farklı satırlar kullanılabilir. Önizlemede her şubenin aktarılacak ders netleri bir satırda gösterilir ve eşleşmeyen şubeler listelenir. İndirilen Excel dosyasının adı aktarılan denemeyi içerir.

**12–Mezun YKS Aktarımı** ekranı, videodaki iki dosyayla çalışmak için ayrı bir giriş sağlar. K12.net’ten indirilen **12-MEZUN ŞUBE GELİŞİM RAPORU.xlsx** dosyasını ve kurumun mevcut **Sınıf Ders Netleri** dosyasını seçin. TYT ve AYT netleri **TM, MF, TYT ve TS (Sözel)** sekmelerinde seçilen ortak deneme satırına yazılır. Videodaki örnekte hedef 4. denemedir.

Genel **YKS Şube Netlerini Aktar** ekranında boş şablon ve ayrı TYT/AYT satırı seçenekleri de kullanılabilir. Yerleşik şablon TS sekmesini içerir. Kendi takip dosyanızda TS yoksa önizleme bunu bildirir, diğer sekmeler aktarılabilir.

**İki raporu birlikte aktar** bağlantısı, bir YKS ve bir LGS raporunu tek Excel dosyasına işler.

LGS ekranında 8. Sınıf Şube Gelişim Raporu veya LGS sınav raporu yüklenebilir. Sınav adından deneme numarası önerilir ve şubelerin Türkçe, Matematik, Fen Bilimleri, İnkılap Tarihi ve İngilizce netleri hedef dosyanın LGS sayfasına aktarılır.

## Öğretmen Başarı Panosu

Üst menüdeki **Öğretmen Panosu** (`ogretmen-panosu.html`), Sınıf Ders Netleri dosyasındaki “Derse giren öğretmen” tablolarından her öğretmenin girdiği şube–dersleri bulur ve deneme bazlı başarıyı gösterir.

- Öğretmen, şube (ör. “12 tm a”) veya ders adıyla Türkçe karakterden bağımsız arama ve branş filtresi.
- Öğretmen başına genel başarı gidişatı, okul ortalamasına göre fark, branş içi sıra, gelişim ve şube–ders bazında grafikler.
- Netler soru sayısına bölünerek başarı yüzdesine çevrilir. Soru sayıları **Soru sayıları** düğmesinden düzenlenebilir (TYT/AYT matematik–geometri ayrımı varsayılan olarak 30+10).
- **Veri kontrolü**: soru sayısını aşan netler, ani değişimler, tam 0 netler, eksik denemeler ve öğretmeni atanmamış dersler.
- Öğretmen raporu veya filtrelenen tüm öğretmenlerin raporları yazdırılabilir / PDF alınabilir.
- Yeni deneme eklendiğinde güncel Excel’i **Güncel Excel’i yükle** ile seçmek yeterlidir; eklenen denemeler bildirilir. Son yüklenen veri sunucuda saklanır; giriş yapan herkes pano açıldığında bu veriyi görür.

## Giriş ve sunucu

Uygulama yalnızca giriş yapan kullanıcılara açılır. `server/server.js` (Node.js 22, ek paket yok) hem sayfaları sunar hem de girişi doğrular:

- Giriş yapılmadan yalnızca giriş ekranı (`/login`), `studio.css` ve `/healthz` açılır. Diğer sayfalar giriş ekranına yönlendirir, uygulama dosyaları 401 döner.
- Parolalar scrypt özetiyle saklanır. Oturum 8 saatlik, HttpOnly ve SameSite=Lax, HMAC ile imzalı bir çerezdir. Sunucu tarafında oturum tutulmaz, bu yüzden birden çok kopya aynı `SESSION_SECRET` ile sorunsuz çalışır.
- Başka siteden gelen giriş ve çıkış istekleri reddedilir. Aynı kullanıcı adıyla 5 hatalı denemede hesap 15 dakika kilitlenir; kilit kopya başına bellekte tutulur.
- Girişler, başarısız denemeler ve çıkışlar stdout'a JSON satırı olarak yazılır (kullanıcı adı ve IP; parola asla yazılmaz).
- Çıkışta tarayıcıda saklanan öğretmen panosu verisi silinir.

### Ortam değişkenleri

| Değişken | Açıklama |
| --- | --- |
| `SESSION_SECRET` | Zorunlu. `node server/kullanici-ekle.js --gizli-anahtar` ile üretilir. Değiştirilirse tüm oturumlar kapanır. |
| `AUTH_USERS` | Zorunlu. `kullanici:özet` biçiminde, virgülle ayrılmış liste. Özet `node server/kullanici-ekle.js <kullanici>` ile üretilir (parola en az 10 karakter). Listeden çıkarılan kullanıcının açık oturumu da hemen geçersiz olur. |
| `SESSION_HOURS` | Oturum süresi (saat), varsayılan 8. |
| `TRUST_PROXY` | Coolify/Traefik arkasında `true`: gerçek istemci IP'si `X-Forwarded-For`'dan okunur. |
| `COOKIE_SECURE` | Varsayılan `true` (yalnızca HTTPS). Yerel `http://localhost` denemesinde `false`. |
| `PORT` | Varsayılan Docker'da 80, doğrudan çalıştırmada 8080. |
| `DATA_DIR` | Öğretmen panosunun ortak verisinin klasörü. Docker'da `/app/data`; Coolify'da bu yola kalıcı depolama bağlanmalı. Boşsa veri yalnızca tarayıcıda kalır. |

Eksik veya hatalı yapılandırmada sunucu başlamaz ve neyin eksik olduğunu yazar.

### Coolify

1. Uygulamayı Dockerfile ile derle; port 80 kalır, sağlık denetimi `/healthz`.
2. Environment Variables bölümüne `SESSION_SECRET`, `AUTH_USERS` ve `TRUST_PROXY=true` ekle.
3. Persistent Storage bölümünde `/app/data` yoluna bir volume bağla. Öğretmen panosunun verisi burada tutulur; bağlanmazsa her dağıtımda silinir.
4. Yeni kullanıcı için `AUTH_USERS` sonuna `,yenikullanici:özet` ekleyip yeniden başlat.

### Yerel çalıştırma

```bash
cp .env.example .env   # değerleri doldur, COOKIE_SECURE=false
node --env-file=.env server/server.js
```

## Test

Giriş sistemi: `npm test` (veya `node --test tests/auth.test.cjs`). Ek paket gerekmez.

Excel motoru: `npm install --no-save playwright` ve `npx playwright install chromium` sonrasinda `node tests/engine.test.cjs` calistirin. Mevcut bir Chromium tabanli tarayici icin `BROWSER_EXECUTABLE` tanimlanabilir.

## Statik barındırma

GitHub Pages, Vercel gibi yalnızca statik dosya sunan ortamlar giriş kontrolünü çalıştıramaz; bu yüzden depoda bunlara ait ayar yok. Canlı kullanım için Docker (Coolify) kullan.

## Lisans

Gomulu JSZip 3.10.1, MIT/GPLv3 lisanslidir; telif bildirimi jszip.min.js basindadir.

## Erişim ve saklanan veriler

Uygulamaya yalnızca `AUTH_USERS` içindeki kullanıcılar giriş yapabilir. Excel dosyaları tarayıcıda işlenir. Sunucu (`DATA_DIR`, yalnızca giriş yapanlara açık) şunları saklar:

| Yol | İçerik |
| --- | --- |
| `ogretmen-panosu.json` | Panonun kullandığı netler ve öğretmen eşleşmeleri |
| `pano/` | Pano verisinin son 10 sürümü (panodaki "Önceki sürümler" ile geri yüklenir) |
| `dosyalar/takip/`, `dosyalar/yks/` | Araçlardan indirilen son ana Excel dosyaları, son 10 sürüm |
| `ayarlar.json` | Panonun soru sayıları |

Şube Netlerini Aktar aracında güncel Excel indirildiğinde dosya `dosyalar/takip/` altına kaydedilir ve Öğretmen Panosu aynı dosyadan kendiliğinden güncellenir. Araçlar bir sonraki açılışta "Son kaydedilen dosyayı kullan" düğmesini gösterir.

**Yedek:** Kalıcı depolama (`/app/data`) için Coolify'da yedek tanımlı değilse, panodaki "Ana dosyayı indir" düğmesiyle son ana Excel ara sıra bilgisayara indirilebilir; pano bu dosyadan yeniden kurulabilir.
