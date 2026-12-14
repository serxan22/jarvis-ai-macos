# Computer Use və avtomatlaşdırma

## İcazələr və idarəetmə

| İcazə | Nə üçün lazımdır |
| --- | --- |
| Microphone | Mövcud səsli söhbət və yerli aktivləşdirmə |
| Accessibility | Ön proqramı oxumaq, seçilmiş elementlər, menyular, qısayollar və idarəetmə |
| Screen Recording | Ön pəncərədən bir şəkil almaq, önizləmə və OCR |
| Automation | Safari, Chrome, Notes, Mail, Calendar, Reminders və System Events-ə Apple Events göndərmək |
| Files and Folders | Desktop, Downloads və Documents daxilində istifadəçi əmrləri |

macOS Automation icazəsi proqram cütü üzrə verilir. Paneldəki yoxlama System Events-i sınayır. Safari, Notes və digər tətbiqlər ilk uyğun əməliyyatda ayrıca soruşa bilər. Screen Recording dəyişdikdə tətbiqi bağlayıb açmaq lazım gələ bilər. Full Disk Access tələb olunmur.

Computer Use bölməsində proqram siyahısında göstərilən tətbiqlərin ön pəncərəsinə qrafik giriş mümkündür. Əllə siyahını dəyişmək olar. Terminal, parol menecerləri, sistem təhlükəsizlik pəncərələri və digər qorunan proqramlar qrafik əməliyyatlardan kənarda saxlanır. Terminalı açmaq və sabit diaqnostika əmrləri mövcuddur.

**Dayandır** hazırkı planı ləğv edir və növbəti mərhələləri işə salmır. macOS-a artıq göndərilmiş əməliyyatın təsirini geri çevirməyə bilər. **Fasilə ver** cari mərhələ bitəndə gözləyir. **Davam et** qalan mərhələləri işə salır. Səsli dayandırma əmri aktiv tapşırıq zamanı lokal Whisper ilə işlənir. Model yüklü deyilsə və ya səs yaxşı tanınmırsa düymə və göstərilən qısayol mövcuddur.

### Brauzer, musiqi və tətbiqlər

- Safari-də **Settings → Advanced → Show features for web developers**, sonra **Developer** ayarlarında **Allow JavaScript from Apple Events** seçimini yoxla. Chromium brauzerlərində oxşar seçim adətən **View → Developer** menyusundadır. Native açılış və bəzi tab əməliyyatları ayrıca Automation icazəsi ilə işləyir. Firefox-da açılış və ümumi Accessibility mümkündür. Orqanik nəticə seçimi, forma və pleyer idarəetməsi Safari, Chrome, Brave və Edge üçündür.
- Google axtarışında JARVIS yalnız tanıdığı əsas nəticə bölgələrində, reklam işarələri xaricində olan bağlantıları sayır. Razılıq səhifəsi, CAPTCHA və ya dəyişmiş nəticə səhifəsi çıxarsa, tapşırıq dayanır və səbəb görünür.
- Qeydiyyat formasında ad, soyad, email, şəhər kimi görünən sahələr dəstəklənir. Doldurma həmin sayta məlumat göstərə biləcəyi üçün təsdiqlə aparılır. Göndəriş ayrıca təsdiqlənir, nəticə göndərmə sorğusunun verilməsi kimi göstərilə bilər. Parollar, ödəniş sahələri, sosial paylaşım və müqavilə təsdiqi üçün avtomatik forma əməliyyatı yoxdur.
- YouTube-da ilk video uyğunluğu üçün **Ayarlar → YouTube Data API açarı** opsionaldır. [Google Cloud Console](https://console.cloud.google.com/) layihəsində YouTube Data API v3 aktiv edilməlidir. Açar olmadan tətbiq brauzerin nəticə səhifəsində reklamsız video seçməyə çalışır. Safari və Chrome oynatmanı və tam ekranı bloklaya bilər. JARVIS videonu açır, pleyer vəziyyətini oxuyur və təsdiqlənmədikdə bunu bildirir. İzləmə tarixçəsi saytın öz səhifəsindən oxunur. Bunun üçün brauzerdə hesab açıq, tarixçə aktiv olmalıdır.
- Spotify AppleScript və Premium Web API yolları əvvəlki kimi saxlanır. JARVIS-in idarə etdiyi YouTube pleyerində və Spotify-da danışıq zamanı səs azalır. Bərpa zamanı xam səs dəyəri və video identifikatoru yoxlanır.
- Notes-da yeni qeyd, başlıq, tam başlıqla tapmaq, dünən yaradılan qeydləri seçmək, mətn əlavə etmək və diktədən istifadə etmək var. Diktədə tanınan mətn saxlanır, ayrıca redaktə istəyi veriləndə mətn dəyişdirilə bilər. Təhlükəsizlik üçün əlavə/şəkilli qeydin HTML mətnini bütöv dəyişdirmə əməliyyatı rədd edilir.
- Apple Calendar-da yerli tədbirlərə baxmaq və adı dəqiq seçilən təqvimə iştirakçısız tədbir yaratmaq mümkündür. Apple Reminders açıq xatırlatmaları göstərir və dəqiq siyahıya yeni xatırlatma əlavə edir. Apple Mail adı deyilən tək email ünvanına qaralama yaradır, göndəriş əmri isə tam mətn və ünvan ilə ayrıca təsdiqlənir. Google Calendar və Gmail OAuth inteqrasiyaları saxlanır.
- Finder, Preview və ofis proqramları ilə uyğun lokal fayllar açıla bilir. JARVIS Word `.docx` formatında yeni sənəd yaradır və mətnini oxuyur. Excel, PowerPoint, Pages, Numbers, Keynote, Telegram, WhatsApp, Messages və VS Code üçün proqram açılışı və ümumi Accessibility mövcuddur. Hər birinin xüsusi daxili əməliyyatları ayrıca inteqrasiya olunmayıb.

### Fayllar, ekran və sistem

Fayl yolu nümunəsi `Downloads/hesabat.pdf`. Desktop, Downloads və Documents istifadə olunur. Geniş axtarış dərinlik və fayl sayı ilə məhdudlanır. Simvolik keçidlər və JARVIS layihə ünvanları istisna edilir. Mövcud faylın üstünə yazılmır. Faylı köçürmək, adını dəyişmək və Səbətə atmaq ayrıca təsdiq tələb edir. PDF endirməsi birbaşa ictimai HTTPS PDF-i qəbul edir, maksimal ölçü 30 MB-dır. ZIP açılarkən qovluq sərhədindən çıxan yollar və simvolik keçidlər rədd edilir. Böyük arxiv məhdudiyyəti 128 MB-dır.

Ekran əmrləri əlçatanlıq ağacından başlaya bilər. Şəkil lazım olanda yalnız birmənalı seçilən ön pəncərənin görüntüsü saxlanır. Önizləmə üç dəqiqədir, yerli tarixçəyə yazılmır. OCR Vision ilə cihazda emal olunur. Şəkli Gemini-yə göndərmək və xüsusi sənəd, qeyd və səhifə məzmununu paylaşmaq ayrıca təsdiq tələb edir. Təsdiqləmədən əvvəl önizləməyə bax. Qorunan xanalara avtomatik giriş verilmir. Ekran və veb məzmunu tapşırıq mənbəyi sayılmır.

Swift köməkçisi olduqda koordinatlı kursor və klik işlədə bilir. Köməkçi yığılmasa, AppleScript/JXA pəncərə siyahısı, mətn və düymə əməliyyatlarının bir hissəsi, sistem qısayolları və Vision OCR üçün alternativ yol istifadə edir. Təsdiq pəncərəsindən sonra əvvəlki proqram və pəncərə yenidən yoxlanır. Tətbiq gözlənilən UI elementini təsdiqləyə bilmirsə növbəti mərhələni başlamır.

Focus üçün **Shortcuts** tətbiqində **JARVIS Focus On** və **JARVIS Focus Off** adlı öz qısayollarını yarat. Qısayol olmayanda Focus ayarları açılır. Bluetooth on/off və avtomatik JBL qoşulma üçün opsional `blueutil`, ekran parlaqlığı üçün isə mövcud `brightness` dəstəyi istifadə olunur. Mac-in söndürülməsi, yenidən başladılması və proqramın məcburi bağlanması təsdiq istəyir.

### Paket imzası

Yeni paketdə bütün iç proqramlar, kitabxanalar və Framework vahid imza ilə imzalanır. FinderInfo və resource fork yalnız yeni quraşdırma nüsxəsindən təmizlənir. Yerli ad-hoc rejimdə paket üçün Hardened Runtime tətbiq edilmir. Uyğun Developer ID imza sertifikatı olan mühitdə `JARVIS_CODESIGN_IDENTITY` dəyəri ilə eyni sertifikat və Hardened Runtime istifadə olunur. Library validation-u söndürən entitlement qoyulmur. SIP, Gatekeeper və Electron renderer sandbox ayarları sistemdə dəyişmir. [Apple library validation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.cs.disable-library-validation)

Quraşdırıcı əvvəlcə Node testlərini, sonra imzanı və təcrid edilmiş profildə pəncərə + ONNX açılışını yoxlayır. Fayllar əvəzlənməzdən əvvəl uğursuzluq olarsa köhnə proqram yerində qalır. API açarları mövcud Keychain şifrələməsindən istifadə edir. İmza dəyişəndən sonra macOS Keychain girişini soruşarsa, yeni tətbiqi tanıyırsansa icazə ver. Quraşdırıcı açar dəyərlərini oxumur və köçürmür.

### Rəsmi sənədlər

- [Apple Accessibility API](https://developer.apple.com/documentation/applicationservices/1462085-axuielementcopyattributevalue) · [Vision OCR](https://developer.apple.com/documentation/vision/recognizing-text-in-images)
- [Safari Developer ayarları](https://developer.apple.com/documentation/safari-developer-tools/developer-settings) · [Electron desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer)
- [YouTube Data axtarışı](https://developers.google.com/youtube/v3/search/list) · [YouTube oynatma məhdudiyyətləri](https://developers.google.com/youtube/iframe_api_reference)
- [Calendar avtomatlaşdırması](https://developer.apple.com/library/archive/documentation/AppleApplications/Conceptual/CalendarScriptingGuide/Calendar-LocateanEvent.html)
