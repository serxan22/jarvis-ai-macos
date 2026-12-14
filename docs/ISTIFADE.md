# Audio, API hesabları və nasazlıqlar

JARVIS AI 2.1 üçün yeniləmə addımları əsas README-də, macOS idarəetməsi [Computer Use təlimatında](COMPUTER-USE.md) verilib.

## Provayderlər və xərc

3 dekabr 2026 tarixində yoxlanmış məlumat. Aşağıdakı qiymətlər ABŞ dolları ilədir.

| Xidmət | Model | Rəsmi qiymət |
| --- | --- | --- |
| Gemini | `gemini-4-live` | Google məhdud Free Tier göstərir. Ödənişli səviyyədə hər 1 milyon səs tokeni üçün giriş $3, çıxış $12. Mətn üçün giriş $0.75, çıxış $4.50. |
| OpenAI | `gpt-realtime-2.1-mini` | Hər 1 milyon səs tokeni üçün giriş $10, çıxış $20, keşlənmiş giriş $0.30. Mətn üçün giriş $0.60, çıxış $2.40. |
| Lyria | `lyria-3-clip-preview` və `lyria-3.5` | 30 saniyəlik klip $0.04, tam mahnı $0.08. Hər sorğu ayrıca təsdiq istənir. |

Gemini 4 Live 2 dekabrda yayımlanmağa başlayıb. Hesabında model hələ görünməsə, AI Studio və API layihəsinin model imkanlarını yoxla. Alternativ model kimi `gemini-3.8-live` seçilə bilər. Azərbaycan, ingilis, türk və rus dilləri Gemini Live dil siyahısındadır. Səsli danışıqda model dilə uyğunlaşır. Azərbaycan tələffüzünü öz şəraitində sına.

Google AI Pro və ChatGPT Plus ayrı məhsul abunəlikləridir. Tətbiqə API açarını yalnız həmin xidmətin geliştirici panelindən daxil et. Tətbiq ödəniş hesabı açmır. Bulud söhbəti və axtarış standart olaraq söndürülüb. API taymeri və gündəlik axtarış/mahnı limitləri tətbiq daxilindədir. Göstərilən dollar rəqəmi canlı token telemetriyasından və Lyria sorğularından təxmindir. Dəqiq məbləği hesabın billing panelindən yoxla. Axtarış haqqı, OpenAI transkripsiya və keş fərqləri, başqa modellər və tarif dəyişiklikləri bu hesablamada tam əhatə olunmur.

- [Gemini Live sənədləri](https://ai.google.dev/gemini-api/docs/live)
- [Gemini Live dilləri və imkanları](https://ai.google.dev/gemini-api/docs/live-guide#supported-languages)
- [Gemini API tarifləri](https://ai.google.dev/gemini-api/docs/pricing)
- [Gemini API hesablaşması](https://ai.google.dev/gemini-api/docs/billing)
- [Gemini API açarı](https://aistudio.google.com/app/apikey)
- [OpenAI Realtime](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini)
- [OpenAI API tarifləri](https://developers.openai.com/api/docs/pricing)
- [OpenAI API və ChatGPT Plus hesablaşması](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)
- [OpenAI API açarları](https://platform.openai.com/api-keys)
- [Lyria API sənədləri](https://ai.google.dev/gemini-api/docs/music-generation)

Lokal sərbəst söhbət üçün müstəqil [Ollama](https://ollama.com/download/mac) quraşdır, öz Mac-də işlət və `ollama pull qwen2.5:3b` ilə modeli endir. Ayarlarda **Lokal Ollama** seç. Bu rejim yerli səs tanıma, ayrı mətn modeli və macOS-un yerli səs sintezindən istifadə edir. Azərbaycan səsi quraşdırılmayıbsa türk və ya standart sistem səsi seçilir. Bulud səsi ilə eyni təbii tələffüzü gözləmə.

## Spotify və Google OAuth

**Spotify.** Quraşdırılmış masaüstü Spotify-ı bir dəfə aç. macOS Automation icazəsini ver. Pleyer açıqdırsa, AppleScript ilə dəstəklənən oynat, saxla, əvvəlki, növbəti və lokal səs əmrləri hesabdan və cihazdan asılıdır. Ad, janr və şəxsi siyahılar üzrə avtomatik seçmək üçün [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) üzərindən Development Mode tətbiqi yarat və `http://127.0.0.1:43826/oauth/callback` ünvanını eynilə Redirect URI kimi qeyd et. Client ID-ni Ayarlarda saxla və **Spotify · qoş** düyməsinə bas. Development Mode tətbiq sahibinə Spotify Premium, Web API oynatma əmri isə istifadəçiyə Premium tələb edir. Məhdudiyyət və ya aktiv Spotify Connect cihazı yoxdursa, tətbiq AppleScript və ya əl ilə oynatmaq üçün Spotify axtarışına keçir. Yerli mahnı seçimləri və Spotify top tracks şəxsi seçimlər üçün istifadə oluna bilər. YouTube brauzerdə axtarış açır. Apple Music yerli kitabxana/siyahı və axtarış açılışını dəstəkləyir. [Spotify Developer Mode](https://developer.spotify.com/documentation/web-api/concepts/quota-modes) · [Oynatma API](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback)

**Google.** [Google Cloud Console](https://console.cloud.google.com/) üzərindən layihədə Google Calendar API və Gmail API-ni aktiv et. OAuth consent screen-i hazırla, şəxsi hesabını test istifadəçisi et və `Desktop app` tipli OAuth açarı yarat. Ayarlara Client ID və Client Secret yaz, sonra **Google Calendar və Gmail · qoş** düyməsini seç. Calendar və Gmail icazələri oxuma üçündür. Ayrı pəncərədə təsdiq verməzdən əvvəl məktub mətni və tədbir adı səs modelinə ötürülmür. Gmail ən son beşədək inbox məktubunun mövzu, göndərən və mətn hissəsini oxuya bilir. Şəxsi botun test rejimində Google yenidən giriş tələb edə bilər. [Desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app)

**Sənədlər.** Faylı macOS seçim pəncərəsindən seç. TXT, MD, CSV, JSON və mətn qatı olan PDF dəstəklənir. Limit 10 MB, PDF üçün ilk 25 səhifəyə qədər, çıxarılan mətn üçün 10 000 simvoldur. Skan edilmiş PDF üçün əvvəlcə OCR lazımdır. Fayl oxunuşunun səs modelinə göndərilməsi ayrıca təsdiqlənir.

## JBL və mikrofon

- JBL səslənmirsə, **Ayarlar → Test səsi** ilə yoxla. Audio çıxış seçimində JBL-i seç və vərəqi saxla. Spotify başqa çıxışa gedirsə, macOS-un öz sistem çıxışını JBL et. JBL görünmədikdə JARVIS MacBook dinamikini seçməyə çalışır.
- Bluetooth bağlantısı kəsiləndə JBL-i aç və əvvəldən qoşalaşdırıldığı Mac-i seç. Opsional `blueutil` qurmusansa, **JBL-i yenidən qoş** düyməsi və avtomatik qoşulma həmin cihazı axtarır. Sönmüş dinamikin fiziki işə salınması istifadəçidən asılıdır. Dəstəklənən modellərdə JBL sənədi 20 dəqiqəlik fəaliyyətsizlikdən sonra standby göstərir. Daimi səs yollamaq söndürmə davranışını dəyişə və batareyanı boşalda bilər. Tətbiq belə səs yollamır. [JBL Charge 5 təlimatı](https://support.jbl.com/on/demandware.static/-/Sites-masterCatalog_Harman/default/dw5a5b5157/pdfs/PA_JBL_Charge%205_QSG_Global.pdf) · [blueutil](https://github.com/toy/blueutil)
- Otaqda MacBook mikrofonundan eşidilə biləcək məsafədə danış. Musiqi çox yüksəkdirsə Bluetooth dinamikinin səsini azalt və aktivləşdirmə üçün **Mikrofon həddi** parametrini kiçik addımla tənzimlə. Söhbət açıldıqda tətbiq Spotify/Apple Music səsini azaldır, sonra bərpa edir.
- Chromium səs emalı, yerli VAD və gecikmə/səs həddi ilə əks-səda azalır. Bluetooth məsafəsi, otaq və səs səviyyəsi nəticəni dəyişir. Öz səsinə cavab vermə halında **Danışıq zamanı sözünü kəs** seçimini söndür. Bu rejim cavab və qısa sonrakı intervalda mikrofonun emalını bloklayır. Bluetooth çıxış gecikməsi ilə canlı söz kəsmənin keyfiyyəti Mac-də yoxlanmalıdır.
- Mac yuxuya gedəndə sessiya bağlanır. Qapağı bağlı və dərin yuxuda səsli aktivləşdirmə işləmir. Yuxudan qayıdanda səs siyahısı yenilənir.
- Parlaqlıq üçün [brightness](https://formulae.brew.sh/formula/brightness) köməkçisi lazımdır. Köməkçi əlçatmazdırsa, Diaqnostikadan ekran ayarlarını aça bilərsən.

## iPad üçün lokal panel

Ayarlar bölməsində lokal şəbəkə panelinə icazə ver, ayarları saxla, sonra **Lokal paneli aç** seç. Eyni şəbəkədə panelin göstərdiyi HTTPS ünvanını Safari-də aç. İstifadəçi adı `jarvis`, şifrə isə paneldəki təsadüfi şifrədir. Paneli bağlayanda ünvan və şifrə ləğv olunur. Sertifikat ilk açılışda cihazın yerli yaratdığı sertifikatdır və bir gün qüvvədədir. Tanıdığın şəbəkədə, Mac ekranındakı ünvan və sertifikat izini yoxladıqdan sonra bağlantını qəbul et. Köhnə Safari üçün səhifə sadə HTML, CSS və XMLHttpRequest işlədir. iPad 4-də faktiki TLS/Safari uyğunluğu cihaz əlçatan olduqda yoxlanmalıdır.

Panel söhbətin son hissəsini göstərir və əsas musiqi əmrləri, sessiya, mikrofon və cavab uzunluğunu idarə edir. API açarları, ödəniş təsdiqləri və həssas əməliyyatlar Mac-dədir. Paneli ictimai şəbəkədə açıq saxlamamaq üçün istifadədən sonra bağla.

## Xətalar

| Əlamət | Nəyi yoxla |
| --- | --- |
| Installer endirmədə dayanır | Node.js, npm registry, GitHub və Hugging Face daxil olan şəbəkə bağlantısı. Skripti yenidən işə salmaq olar. |
| Tətbiq və ya Keychain açılmır | Quraşdırıcını öz Mac-də işə sal. Pəncərə macOS tərəfindən bloklanıbsa System Settings → Privacy & Security-də tətbiqin adını yoxla. Yenidən quraşdırmadan sonra macOS açarlara yeni icazə istəyə bilər. |
| Mikrofon icazəsi görünmür | System Settings → Privacy & Security → Microphone bölməsində JARVIS-ə icazə ver. Tətbiqi bağlayıb aç və mikrofona bas. |
| “Jarvis” heç reaksiya vermir | Modelin hazır olduğunu, mikrofonun açıq olduğunu və uyğun giriş cihazını yoxla. “Hey Jarvis” ilə, aşağı fon səsində sına. Əvvəl interfeysdə **Söhbətə başla** ilə səsli əmri yoxla. |
| API sessiyası bağlanır | Seçilmiş modelin həmin API layihəsində açıq olduğunu, açarı, kvotanı və hesabın səviyyəsini yoxla. API bağlantı testi Ayarlardadır. |
| Mac açılarkən JARVIS gəlmir | Ayarı saxla və macOS General → Login Items siyahısını yoxla. Ad-hoc imza ilə sistemin girişdə başlatması bəzi versiyalarda əl ilə Login Items əlavə edilməsini tələb edə bilər. |
| Musiqi əmri qəbul olunmur | Spotify/Music işləməlidir. System Settings → Privacy & Security → Automation icazəsini yoxla. Spotify API üçün aktiv cihaz, OAuth və Premium da tələb oluna bilər. |

Lokal xətalar `~/Library/Application Support/JARVIS AI/activity.log` faylında tarix və texniki kateqoriya ilə qeyd edilir. Mətn, açar və xam səs loga yazılmır. CPU və RAM göstəriciləri **Diaqnostika → Yoxla** bölməsindədir.
