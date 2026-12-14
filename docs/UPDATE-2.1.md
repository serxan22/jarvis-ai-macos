# JARVIS AI 2.1 · Stabilizasiya yeniləməsi

## 2.0 üzərinə yenilə

ZIP-i Downloads qovluğuna çıxar və açılan **JarvisAI** qovluğunda `update.command` faylını işə sal. Finder-dən açılmasa, Terminalda:

```bash
bash ~/Downloads/JarvisAI/update.command
```

Skript `~/Documents/JarvisAI/JARVIS AI.app` ünvanındakı tətbiqi yeniləyir. Yeni paket əvvəlcə təcrid edilmiş profildə açılır. Əvəzləmə başlayanda əvvəlki tətbiq və SQLite ehtiyat nüsxəsi tarixli qovluğa köçürülür. Gemini, Spotify və Keychain bağlantıları, şəxsiyyət mətni, danışıq tərzi, yaddaş və model keşləri eyni istifadəçi profilindən oxunur. macOS imza dəyişdikdə bəzi icazələri yenidən istəyə bilər.

Geri qaytarmaq üçün:

```bash
bash ~/Downloads/JarvisAI/update.command --rollback
```

macOS 13 və daha yeni versiya. Apple Silicon və Intel dəstəklənir. Quraşdırıcı şirkət sertifikatı tələb etmədən lokal ad-hoc imza yarada bilir. Uyğun Developer ID konfiqurasiya etdikdə bir sertifikat və Hardened Runtime istifadə olunur. İmzalar, Electron Framework/Helper Team Identifier dəyərləri və FinderInfo/resource fork yoxlanır. Quraşdırıcı sistem təhlükəsizliyi rejimlərini dəyişmir.

## İşə salandan sonra

1. JARVIS-də **Ayarlar → Mikrofon və dinamik** bölməsində JBL üçün **Əks-səda filtri → Güclü** seçimi var. Söz kəsmə həddən artıq həssasdırsa mikrofon həddini tənzimlə və ya söz kəsməni söndür. Balanslı rejim daha rahat müdaxilə verir. **Şəxsiyyət və səs → Danışıq sürəti** 0.75–1.35× aralığındadır.
2. “Safari-ni aç” və “YouTube-u aç” ilə yoxla. Safari və Chrome daxili tab və pleyer idarəsi üçün macOS Automation icazəsi tələb edir. Brauzerdə **Allow JavaScript from Apple Events** deaktivdirsə, JARVIS bunu ayrıca bildirir.
3. Təkrar problem çıxarsa, **Diaqnostika → Export Debug Report** seç. Hesabatda alət adı, redaktə olunmuş texniki xəta, nəticə statusu, təkrar sayı, səs növbəsi, API gecikməsi, CPU/RAM və icazələr görünür. Mətn və səs sorğuları, alət arqumentləri, API açarları, OAuth tokenləri, cihaz identifikatorları və yaddaş qeydləri hesabat strukturuna daxil edilmir.

Əlavə məlumat [Computer Use təlimatında](COMPUTER-USE.md), əvvəlki audio və hesab ayarları [istifadəçi təlimatında](ISTIFADE.md), yoxlama nəticələri [test hesabatındadır](TESTLER.md).
