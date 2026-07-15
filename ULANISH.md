# Backend bilan ulanish qo'llanmasi

Backend URL: `https://be81-2a09-bac1-5be0-d60-00-39b-a1.ngrok-free.app`

Bu URL sizning `.env` faylida allaqachon to'g'ri kiritilgan (`API_URL` va `SOCKET_URL`).
Pastda ikkita alohida narsa tushuntirilgan: **(1) Printer Agent backendga qanday ulanadi** va **(2) sizning POS/frontend qaysi URLga request yuborishi kerak**.

---

## 1. Printer Agent (Windows dastur) → Backend

Bu qism avtomatik ishlaydi, sizdan hech narsa talab qilinmaydi — faqat `.env` to'g'ri bo'lsa bo'ldi.

`.env` faylida (`d:\Desktop\x-print-service\.env`):

```env
API_URL=https://be81-2a09-bac1-5be0-d60-00-39b-a1.ngrok-free.app
SOCKET_URL=https://be81-2a09-bac1-5be0-d60-00-39b-a1.ngrok-free.app
```

`.env` o'zgartirilgandan keyin xizmatni qayta ishga tushiring:

```bash
node dist/main.js stop
node dist/main.js start
```

Agent ishga tushganda:
1. `SOCKET_URL` orqali Socket.IO bilan ulanadi (JWT token bilan autentifikatsiya).
2. Har 20 sekundda `printer:heartbeat` yuboradi.
3. Backend `printer:print` eventini yuborsa — chek avtomatik chop etiladi.

Agar hali faollashtirilmagan bo'lsa (activation qilinmagan), brauzerda oching:

```
http://localhost:4455
```

va backend dashboard'dan olingan **6 xonali kodni** kiriting. Bu kod `POST {API_URL}/activate` ga yuboriladi va javobida JWT token qaytadi.

---

## 2. Sizning POS/frontend dasturi → Printer Agent

**Muhim:** Chek chop etish uchun request **backend ngrok URLga emas**, balki har bir kassa kompyuterida ishlayotgan **Printer Agent'ning lokal API'siga** yuboriladi:

```
http://127.0.0.1:4455
```

yoki

```
http://localhost:4455
```

Bu — kassa kompyuterining o'zida ishlaydigan mahalliy server, tashqi internetdan ochilmaydi (faqat `127.0.0.1`ga bog'langan).

### Asosiy endpointlar

| Method | URL | Vazifasi |
|---|---|---|
| `GET` | `http://localhost:4455/status` | Agent holati (ulangan/ulanmagan, printer nomi va h.k.) |
| `GET` | `http://localhost:4455/activation/status` | Faollashtirilganmi yoki yo'q |
| `POST` | `http://localhost:4455/activate` | 6 xonali kod bilan faollashtirish — body: `{ "code": "582941" }` |
| `GET` | `http://localhost:4455/printers` | O'rnatilgan printerlar ro'yxati |
| `POST` | `http://localhost:4455/printers/test-print` | Test chek chop etish |
| `GET` | `http://localhost:4455/logs?lines=200` | So'nggi loglarni ko'rish |

### Amaliy chek chop etish oqimi

Haqiqiy sotuv cheki **backend orqali** yuboriladi, Printer Agent'ga to'g'ridan-to'g'ri emas:

```
Sizning backend serveringiz  ──(Socket.IO: printer:print event)──▶  Printer Agent
```

Ya'ni backend (ngrok orqasidagi server) tegishli `deviceId`/`branchId` ulangan socket'ga `printer:print` eventini yuboradi, Printer Agent uni qabul qilib chek chop etadi va natijasini (`printer:printed` yoki `printer:error`) qaytarib yuboradi.

Sizning ilovangiz (kassa frontend) odatda faqat quyidagilar uchun `localhost:4455` ga murojaat qiladi:
- Agent holatini tekshirish (`/status`)
- Faollashtirish (`/activate`)
- Test chek chiqarish (`/printers/test-print`)

---

## Xulosa

| Kim | Qaysi URLga | Nima uchun |
|---|---|---|
| Printer Agent (Windows) | `https://be81-...ngrok-free.app` (`.env`dagi `API_URL`/`SOCKET_URL`) | Backendga ulanish, Socket.IO orqali print buyruqlarini olish |
| Kassa dasturi / frontend | `http://localhost:4455` | Har bir kompyuterdagi lokal agentni boshqarish (status, activate, test-print) |
| Backend (server tomon) | Socket.IO orqali ulangan agentga event yuboradi | Haqiqiy chek chop etish buyrug'i shu yerdan keladi |

Agar socket ulanmasa, tekshiring:
```bash
curl http://localhost:4455/activation/status
```
Status `EXPIRED` bo'lsa, agent tokenni avtomatik yangilashga harakat qiladi. Ulanish umuman bo'lmasa — ngrok URL ishlab turganini va firewall 443-portni bloklamayotganini tekshiring.
