# Sathu

แอป desktop บน Windows สำหรับงาน deploy รวม Git, Notes, Terminal (Git Bash), SSH และ VPN ไว้ในหน้าต่างเดียว

## ติดตั้ง

ใช้ได้กับ Windows แบบ 64-bit บนชิป Intel หรือ AMD ส่วนชิป ARM ยังไม่ได้ทดสอบ เครื่องที่แค่ใช้แอปไม่ต้องลง Node.js

1. ติดตั้ง [Git for Windows](https://git-scm.com/download/win) ด้วยค่าเริ่มต้นก่อน แอปใช้ทั้ง `git`, Git Bash และตัวจำ login GitHub จากชุดนี้
2. เปิดไฟล์ `Sathu Setup <เวอร์ชัน>.exe` ไม่ต้องใช้สิทธิ์ admin
3. เปิด **Sathu** จาก Start Menu

ตัวติดตั้งไม่ได้เซ็นด้วย certificate ถ้าดาวน์โหลดหรือรับไฟล์มาจากเครื่องอื่น Windows SmartScreen อาจเตือน ให้กด More info แล้ว Run anyway เฉพาะเมื่อรู้ว่าไฟล์มาจากไหน

อัปเดตโดยเปิดตัวติดตั้งเวอร์ชันใหม่ทับ และถอนการติดตั้งได้ที่ Settings > Apps ทั้งสองอย่างไม่ลบข้อมูลของแอป

ถ้าเป็นเครื่องใหม่ ทำต่อในหัวข้อถัดไป

## เริ่มใช้บนเครื่องใหม่

### 1. ก็อปข้อมูลจากเครื่องเก่า

ข้ามขั้นนี้ได้ถ้าไม่เคยใช้ Sathu มาก่อน

1. ปิดแอปทั้งสองเครื่อง
2. ก็อปโฟลเดอร์ `notes`, `servers.json` และ `known-hosts.json` จาก `%APPDATA%\Sathu` ในเครื่องเก่า ไปวางที่เดียวกันในเครื่องใหม่ ถ้ายังไม่มีโฟลเดอร์นี้ให้สร้างเอง ไฟล์ชื่อเดียวกันในเครื่องใหม่จะถูกทับ
3. ถ้า SSH ใช้ private key ให้ก็อปไฟล์ key ไปด้วย ไฟล์นี้เป็นความลับ อย่าส่งผ่านแชตหรือใส่ใน git และลบออกจาก USB เมื่อย้ายเสร็จ

สิ่งที่ไม่ตามไปด้วยคือ password ของ SSH, login GitHub และ VPN ต้องตั้งใหม่ตามขั้นถัดไป

### 2. ตั้งค่าครั้งแรก

**Git** ตั้งชื่อและอีเมลที่จะติดไปกับ commit หนึ่งครั้งในหน้า Terminal

```bash
git config --global user.name "ชื่อ"
git config --global user.email "อีเมล"
```

**GitHub** ใช้ `git clone <ที่อยู่ repo>` ในหน้า Terminal แล้วกด **เปิด repo** ในหน้า Git หน้าต่าง login จะขึ้นมาเองเมื่อจำเป็น เช่น ตอน clone repo ที่เป็น private หรือตอน push ครั้งแรก

**SSH** ใส่ password ใหม่ในหน้าแก้ไข server เพราะค่าเดิมเข้ารหัสผูกกับบัญชี Windows ของเครื่องเก่า ถ้าใช้ private key แล้ววางไฟล์คนละที่กับเดิม ให้เลือกไฟล์ใหม่ด้วย

**VPN** กด **เพิ่ม VPN** แล้วใส่ server, ชนิด tunnel และ pre-shared key ตามที่ผู้ดูแล VPN ให้มา กด **ต่อ** ครั้งแรกจะมีหน้าต่างของ Windows ให้ login ถ้าเลือกให้จำรหัสไว้ ครั้งต่อไปจะกดต่อได้เลย

ถ้ารหัสถูกแต่ยังต่อไม่ติด VPN นั้นอาจใช้วิธียืนยันตัวตนที่ต่างจากค่าเริ่มต้นของ Windows ให้กด **เปิดหน้า VPN ของ Windows** แล้วแก้ตามคู่มือของผู้ดูแล VPN

## รันจาก source

โค้ดของแอปอยู่ในโฟลเดอร์ `sathu` ต้องมี Node.js 22.18 ขึ้นไป

```bash
cd sathu
npm install
npm run dev
```

รันคำสั่งทั้งหมดในโฟลเดอร์ `sathu`

| คำสั่ง | ทำอะไร |
|---|---|
| `npm run dev` | เปิดแอปแบบแก้โค้ดแล้วเห็นผลทันที |
| `npm test` | รันชุดทดสอบ |
| `npm run typecheck` | ตรวจ type |
| `npm run dist` | build ตัวติดตั้งไปที่ `sathu/dist/` |

ตัว dev และตัวที่ติดตั้งใช้ข้อมูลชุดเดียวกัน

## Build ตัวติดตั้ง

1. แก้ `version` ใน `sathu/package.json`
2. รัน `npm run dist` ในโฟลเดอร์ `sathu` ครั้งแรกต้องต่ออินเทอร์เน็ตเพื่อดาวน์โหลดเครื่องมือ
3. ได้ไฟล์ `sathu/dist/Sathu Setup <เวอร์ชัน>.exe`

ค่าของตัวติดตั้งอยู่ใน `sathu/electron-builder.yml` และไอคอนอยู่ใน `sathu/build/`

## ข้อมูลเก็บที่ไหน

ทั้งหมดอยู่ใน `%APPDATA%\Sathu` ของแต่ละเครื่อง ไม่มีการ sync

| ไฟล์ | เก็บอะไร |
|---|---|
| `notes\*.md` | notes |
| `servers.json` | server ของหน้า SSH ส่วน password และ passphrase เข้ารหัสไว้ |
| `known-hosts.json` | host key ที่ยืนยันแล้ว |
| `repos.json` | รายการ repo ที่เคยเปิด |
| `settings.json` | ตำแหน่ง `bash.exe` ถ้าเลือกเอง |
| `window-state.json` | ขนาดและตำแหน่งหน้าต่าง |

สิ่งที่แอปไม่ได้เก็บเอง:

- login GitHub อยู่ใน Git Credential Manager
- VPN และรหัสของ VPN อยู่ใน Windows
- private key อยู่ที่เดิม แอปจำแค่ที่อยู่ไฟล์
