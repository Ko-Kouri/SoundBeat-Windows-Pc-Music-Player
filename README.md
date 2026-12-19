# Sound Beat PC

A modern desktop music player for Windows, developed as part of the Sound Beat software collection.

---

# English

## About

Sound Beat PC is a Windows desktop music player built with Electron and JavaScript. The project aims to provide a modern and practical music playback experience with a focus on user interface design and usability.

## Technologies

- Electron 33
- JavaScript
- HTML & CSS
- Node.js
- Electron Builder

## Features

- Desktop music player for Windows
- Audio file support: MP3, FLAC, WAV, M4A, OGG, AAC
- Modern desktop application architecture
- Windows installer generation
- Custom application icon

## Requirements

Before building the project, make sure you have installed:

- [Node.js](https://nodejs.org/)
- npm (included with Node.js)

## Installation & Build

### 1. Clone the repository

```cmd
git clone YOUR_REPOSITORY_URL
```

### 2. Open the project directory

```cmd
cd "Sound Beat PC"
```

### 3. Install dependencies

```cmd
npm install
```

### 4. Run the application

```cmd
npm start
```

### 5. Build the Windows EXE

```cmd
npm run dist
```

After the build process finishes, the Windows installer will be available inside the `dist` directory.

Expected output:

```text
dist/
    Sound Beat Setup 1.0.0.exe
```

## Automatic Build Using CMD

You can also build the installer automatically using the included batch file:

```cmd
build-release.bat
```

This script automatically:

1. Closes running Sound Beat processes.
2. Removes the previous `dist` directory.
3. Installs project dependencies.
4. Builds the Windows installer.

---

## Developer

**Kouri (Kourosh Raei)**

Independent Developer & Video Editor

---

# فارسی

## درباره پروژه

ساند بیت PC یک نرم‌افزار پخش موسیقی برای سیستم‌عامل ویندوز است که با استفاده از Electron و JavaScript توسعه داده شده است.

هدف این پروژه ارائه تجربه‌ای مدرن، ساده و کاربردی برای پخش موسیقی در کامپیوتر، با تمرکز بر طراحی رابط کاربری و سهولت استفاده است.

## فناوری‌های استفاده‌شده

- Electron نسخه 33
- JavaScript
- HTML و CSS
- Node.js
- Electron Builder

## قابلیت‌ها

- پخش موسیقی در محیط ویندوز
- پشتیبانی از فرمت‌های MP3، FLAC، WAV، M4A، OGG و AAC
- ساختار نرم‌افزاری دسکتاپ
- امکان ساخت فایل نصب ویندوز
- آیکون اختصاصی برنامه

## پیش‌نیازها

قبل از اجرای پروژه، موارد زیر را نصب کنید:

- [Node.js](https://nodejs.org/)
- npm (به‌صورت پیش‌فرض همراه Node.js نصب می‌شود)

## آموزش نصب و ساخت فایل EXE

### مرحله ۱: دریافت سورس پروژه

```cmd
git clone YOUR_REPOSITORY_URL
```

### مرحله ۲: ورود به پوشه پروژه

```cmd
cd "Sound Beat PC"
```

### مرحله ۳: نصب وابستگی‌ها

```cmd
npm install
```

### مرحله ۴: اجرای برنامه

```cmd
npm start
```

### مرحله ۵: ساخت فایل EXE

برای ساخت نسخه ویندوز دستور زیر را وارد کنید:

```cmd
npm run dist
```

پس از اتمام فرایند ساخت، فایل نصب برنامه در پوشه `dist` قرار می‌گیرد.

مسیر خروجی:

```text
dist/
    Sound Beat Setup 1.0.0.exe
```

## ساخت خودکار فایل EXE با CMD

برای راحت‌تر شدن فرایند ساخت، یک فایل به نام `build-release.bat` در سورس پروژه قرار داده شده است.

کافی است در CMD وارد پوشه پروژه شوید و دستور زیر را اجرا کنید:

```cmd
build-release.bat
```

این فایل به‌صورت خودکار مراحل زیر را انجام می‌دهد:

1. بستن پردازش‌های در حال اجرای Sound Beat
2. حذف خروجی قبلی پوشه `dist`
3. نصب وابستگی‌های پروژه
4. ساخت فایل نصب ویندوز با فرمت EXE

---

## توسعه‌دهنده

**Kouri (Kourosh Raei)**

توسعه‌دهنده مستقل و تدوینگر ویدیو

---

**Sound Beat PC — Part of the Sound Beat Software Collection**
