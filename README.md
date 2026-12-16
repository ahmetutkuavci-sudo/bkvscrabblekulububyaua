# BKV Scrabble Kulübü

Bilgi ve Yönetim Paneli. Firebase projesi: `bkvscrabblekulububyaua` (koleksiyon öneki `scrabble_`).

## Firebase Console'da yapılacaklar
1. Authentication > Sign-in method > **E-posta/Şifre** etkinleştir.
2. Firestore Database oluştur; Rules sekmesine `firestore_scrabble.rules` içeriğini yapıştırıp Publish et.
3. Authentication > Settings > Authorized domains: `ahmetutkuavci-sudo.github.io` ekli olsun.
4. Siteden ilk kaydı yap; Firestore > `scrabble_users` içinde bu e-postanın `role` alanını `admin` yap.

Logo: `Logo.jpg` dosyasını klasöre ekleyin. Eagle Ai için `config.js` ile API anahtarı verilir (repoya konmaz).
