# Fahm — Understand Your Taxes 🇵🇰

**AI-assisted personal income tax preparation for Pakistani taxpayers.**

Fahm simplifies the process of understanding, calculating, and preparing personal income tax returns in Pakistan. It combines automated document extraction, tax calculations, AI-powered tax-saving recommendations, and guided FBR IRIS filing instructions in one application.

---

## 🌐 Live Application

**Try Fahm:** [https://taxly-iota.vercel.app/](https://taxly-iota.vercel.app/)
*Note: It is hosted on free tier of vercel so it takes a few minutes to spin up. So, if you try to sign up and it says failed to fetch try again after a few minutes and it should work and also you can select the tier for you account without any payment just click on the tier and it will get subscribed. Thank you for your understanding.*

Explore the deployed application to experience its tax preparation workflow and features.
---

## ✨ Features

### 🧾 Guided Tax Preparation

- Guided personal income tax preparation workflow.
- Support for multiple income sources.
- Taxpayer profile and financial information management.
- Support for salary, freelance, rental, agricultural, and other income categories.

### 🤖 AI-Powered Document Extraction

- Upload financial documents in PDF format.
- Extract relevant financial information automatically.
- Use Google Gemini for document analysis and information extraction.
- Review extracted information before using it in tax preparation.

### 🧮 Pakistani Tax Calculation Engine

- Calculate personal income tax based on Pakistani tax rules implemented in the application.
- Account for different income sources.
- Consider applicable withholding taxes and deductions.
- Generate structured tax calculation results.

### 💡 AI-Powered Tax-Saving Recommendations

- AI-assisted tax-saving suggestions.
- Retrieval-Augmented Generation (RAG) using statutory tax information.
- Recommendations based on taxpayer financial information.
- Groq-powered generation of contextual suggestions.

### 📑 FBR IRIS Filing Guidance

- Generate structured tax filing guidance.
- Provide step-by-step instructions for relevant IRIS forms.
- Organize tax information using relevant FBR tax codes.
- Help taxpayers understand the information required during filing.

### 💾 Tax Return Management

- Save tax return drafts.
- Finalize tax return records.
- View previously saved returns.
- Support a limited revision workflow.

### 👨‍💼 Consultant Escalation

- Request assistance with complex tax situations.
- Submit issues for consultant review.
- Maintain consultant escalation records.

### 🎨 Modern User Interface

- Built with React.
- Responsive interface.
- Light and dark themes.
- Interactive tax preparation workflow.
- Clean dashboard and financial information presentation.

---

## 🛠️ Technology Stack

| Technology    | Purpose                            |
| ------------- | ---------------------------------- |
| React 18      | Frontend application               |
| Vite          | Frontend build tool                |
| Tailwind CSS  | Styling                            |
| Lucide React  | Icons                              |
| Python        | Backend development                |
| FastAPI       | REST API                           |
| Supabase      | Authentication and database        |
| Google Gemini | AI document extraction             |
| Groq          | AI-powered recommendations and RAG |
| PyPDF         | PDF text extraction                |
| Vercel        | Frontend deployment                |

---

## 🏗️ Project Architecture

Fahm follows a frontend-backend architecture.

```text
                 ┌──────────────────────┐
                 │     User / Browser   │
                 └──────────┬───────────┘
                            │
                            ▼
                 ┌──────────────────────┐
                 │   React Frontend     │
                 │   Vite + Tailwind    │
                 └──────────┬───────────┘
                            │
                 ┌──────────┴───────────┐
                 │                      │
                 ▼                      ▼
        ┌────────────────┐    ┌────────────────┐
        │    Supabase    │    │  FastAPI API   │
        │ Authentication │    │  Python Engine │
        │    Database    │    └───────┬────────┘
        └────────────────┘            │
                                      ▼
                           ┌─────────────────────┐
                           │   AI Integrations   │
                           │                     │
                           │   Google Gemini     │
                           │   Groq              │
                           └─────────────────────┘
```

---

## 📂 Project Structure

```text
Fahm/
│
├── backend/
│   ├── main.py
│   └── requirements.txt
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   └── supabaseClient.js
│   │
│   ├── package.json
│   └── ...
│
└── .gitignore
```

---

## 🚀 Getting Started

Follow these instructions to run Fahm locally.

### Prerequisites

Make sure you have installed:

- Node.js and npm
- Python 3.10+
- A Supabase project
- A Google Gemini API key
- A Groq API key

### 1. Clone the Repository

```bash
git clone https://github.com/aly51/Fahm.git

cd Fahm
```

### 2. Configure the Backend

Navigate to the backend directory:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv venv
```

Activate it.

**Windows:**

```bash
venv\Scripts\activate
```

**Linux / macOS:**

```bash
source venv/bin/activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Create a `.env` file inside the `backend` directory:

```env
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=your_groq_api_key

FRONTEND_URL=http://localhost:5173
```

Use your actual credentials and never commit secret keys to GitHub.

Start the backend:

```bash
uvicorn main:app --reload
```

The backend will run at:

```text
http://127.0.0.1:8000
```

FastAPI documentation:

```text
http://127.0.0.1:8000/docs
```

### 3. Configure the Frontend

Open another terminal and navigate to the frontend:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Create a `.env` file inside the `frontend` directory:

```env
VITE_API_URL=http://127.0.0.1:8000

VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Start the frontend:

```bash
npm run dev
```

The application will be available at:

```text
http://localhost:5173
```

---

## 🔑 Environment Variables

### Backend

| Variable                    | Description                              |
| --------------------------- | ---------------------------------------- |
| `SUPABASE_URL`              | Supabase project URL                     |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend Supabase service-role credential |
| `GEMINI_API_KEY`            | Google Gemini API key                    |
| `GROQ_API_KEY`              | Groq API key                             |
| `FRONTEND_URL`              | Frontend URL used for CORS configuration |

The backend also supports alternative Supabase key variable names as implemented in its configuration.

### Frontend

| Variable                        | Description              |
| ------------------------------- | ------------------------ |
| `VITE_API_URL`                  | Backend API base URL     |
| `VITE_SUPABASE_URL`             | Supabase project URL     |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |

**Security Note:** Never expose Supabase service-role keys or private API credentials in frontend environment variables.

---

## 🔌 API Endpoints

The FastAPI backend provides endpoints for application functionality.

| Method | Endpoint                     | Description                                 |
| ------ | ---------------------------- | ------------------------------------------- |
| GET    | `/`                          | API information                             |
| GET    | `/api/health`                | Backend health and integration status       |
| GET    | `/api/me`                    | Retrieve authenticated user information     |
| POST   | `/api/subscribe`             | Update subscription tier                    |
| POST   | `/api/extract-documents`     | Extract information from uploaded documents |
| POST   | `/api/analyze-tax`           | Calculate tax and generate guidance         |
| POST   | `/api/returns/save`          | Save tax return draft                       |
| POST   | `/api/returns/finalize`      | Finalize tax return record                  |
| POST   | `/api/consultant-escalation` | Request consultant review                   |
| GET    | `/api/admin/status`          | Retrieve admin service information          |
| POST   | `/api/admin/upload-law`      | Upload statutory tax information            |

For interactive API documentation, visit `/docs` while the backend is running.

---

## 🧠 AI Integration

Fahm integrates multiple AI technologies for different tasks:

**Google Gemini**

- Financial document extraction.
- Understanding uploaded PDF documents.
- Extracting relevant taxpayer information.

**Groq**

- AI-assisted tax-saving recommendations.
- Retrieval-Augmented Generation (RAG).
- Contextual suggestions using statutory tax information.

**Python Tax Engine**

- Structured tax calculations.
- Tax liability calculations.
- Preparation of IRIS-oriented tax information.

---

## 🔒 Security & Privacy

- Supabase-powered authentication.
- Backend-managed API credentials.
- Environment-based configuration.
- Authenticated backend operations.
- CORS configuration for frontend communication.

Never upload real financial documents or sensitive taxpayer information to an untrusted deployment.

---

## ⚠️ Disclaimer

Fahm is an AI-assisted tax preparation tool intended to help Pakistani taxpayers understand their tax information and prepare for FBR IRIS filing.

Tax calculations and AI-generated recommendations should be independently verified against applicable tax laws and official FBR guidance.

Fahm's application workflow provides filing guidance and maintains tax return records; final submission and verification should be performed through the appropriate official FBR IRIS process.

This project does not replace professional tax advice.

---

## 👨‍💻 Author

**Aly51**

- GitHub: [https://github.com/aly51](https://github.com/aly51)
- Project Repository: [https://github.com/aly51/Fahm](https://github.com/aly51/Fahm)

---

## ⭐ Support

If you find Fahm useful, consider giving the repository a star ⭐ on GitHub.

**Try the live application:** [https://taxly-iota.vercel.app/](https://taxly-iota.vercel.app/)

**Explore the source code:** [https://github.com/aly51/Fahm](https://github.com/aly51/Fahm)

---
Made with ❤️ for Pakistani taxpayers.

Copyright (c) 2026 Zain Ali. All Rights Reserved.

This repository and its source code are proprietary.
No permission is granted to use, copy, modify, distribute,
or sublicense any part of this software without prior
written permission from the copyright owner.

