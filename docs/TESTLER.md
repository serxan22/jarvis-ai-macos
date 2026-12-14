# JARVIS AI 2.1 test hesabatı

Linux x86-64, Node.js 24.22.3 və Electron 45.6.1 mühitində 53/53 avtomatik test keçdi. Mövcud 40 testin üzərinə 13 stabilik ssenarisi əlavə edilib.

| Sınaq | Nəticə |
| --- | --- |
| Canlı WebSocket bağlantısı | Yerli WebSocket sınaq serverində PCM mübadiləsi, kəsilmə, növbəti əmrlə yeni sessiya, köhnə sessiyanın bağlanması və gecikmiş oxutma təsdiqinin rədd edilməsi |
| Gemini alət protokolu | Orijinal tool-call ID ilə cavab, eyni ID üçün bir icra, semantik təkrar planın bloklanması, icazə xətasının bir dəfə göstərilməsi |
| Təkrar, timeout və ləğv | Təhlükəsiz oxuma sorğusunda ən çox iki əlavə cəhd. Yazma/oynatmada qeyri-müəyyən nəticə sonrası avtomatik təkrar yoxdur. Ardıcıl xətadan sonra müvəqqəti dayandırma və cooldown sonrası yeni sorğu. Server ləğvi, timeout və yanlış cavabın göndərilməməsi yoxlanıb. |
| PCM və Bluetooth-a uyğun növbə | Ardıcıllıq boşluğu və təkrar paket, əks-sədanın imitasiya olunmuş gecikmiş izi, fasiləsiz vaxt cədvəli, bir cavab ID-si, həddə çatanda idarəli dayanma |
| Uzunmüddətli işləmə | Səkkiz simulyasiya saatı və 2 400 cavab dövrü. Bu sınaq növbə və yaddaş məntiqini yoxlayır. |
| Electron | Pəncərə, diaqnostika, sınaq mikrofonu, AudioWorklet və real Web Audio qrafikində sıfır səsli PCM oxutması işlədi. Təcrid edilmiş açılış profilində ONNX və Transformers yükləndi. |
| Safari, Spotify və YouTube | Bundle ID və simvolik keçid, icazə olmadıqda bir açılış sorğusu, nəticəsi naməlum Spotify əmrinə ikinci oynatma göndərməmək və YouTube-da yalnız bir oynatma cəhdi test ssenarisi ilə yoxlandı. |
| Profil və paket | Köhnə SQLite və şəxsiyyət ayarları testdə qorundu. macOS arm64/x64 paket strukturu, tətbiq identifikasiya nömrəsi, ZIP və Bash sintaksisi yoxlandı. |

## Fiziki cihazda qalan sınaqlar

Son macOS imzası, Team Identifier çıxışı, Finder açılışı, Keychain icazəsi, canlı Safari/Chrome/Notes/Spotify və həqiqi Gemini hesabı macOS-da ayrıca yoxlanmalıdır. Fiziki JBL Charge 5, MacBook Air M2 səs gecikməsi, otaqdakı əks-səda, söz kəsmə və uzunmüddətli CPU/RAM istifadəsi bu mühitdə ölçülməyib. Linux-da gedən səkkiz saat hesablanmış ssenaridir.

Mənbə qovluğunda testləri yenidən işə salmaq üçün:

```bash
npm --prefix app ci --ignore-scripts
node --test tests/*.test.mjs
```
