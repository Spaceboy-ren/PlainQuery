# Local Text-to-SQL (PlainQuery)

Local Text-to-SQL is a lightweight, locally-hosted web application that allows users to query a PostgreSQL database using natural language. It bridges the gap between conversational English and complex SQL by automatically understanding your database schema and safely retrieving the data you ask for.

## Features
- **Natural Language to SQL:** Type questions in plain English and automatically translate them into functional PostgreSQL queries.
- **Automatic Schema Extraction:** Seamlessly reads tables, columns, data types, and foreign-key relationships from the connected database to provide accurate context to the AI.
- **Self-Correcting Retry Loop:** If the LLM generates a SQL query with a syntax error, the backend automatically catches the error and feeds it back to the AI for self-correction (up to 5 attempts).
- **Safety Guardrails:** Strictly enforces read-only access by validating that queries start with `SELECT` or `WITH`. Dangerous commands like `DROP`, `DELETE`, `UPDATE`, or `INSERT` are completely blocked out.
- **Fully Local AI:** Utilizes Ollama running the `deepseek-coder:6.7b` model locally, ensuring your database schema and queries never leave your machine.
- **Dynamic Display:** Evaluates the returned data and renders arbitrary result sets cleanly in a responsive, vanilla HTML table.

## Getting Started

To run this project locally, ensure you have **Node.js**, **PostgreSQL**, and **Ollama** installed on your machine. You will also need to pull the required LLM model by running `ollama run deepseek-coder:6.7b` in your terminal.

1. Ensure your `.env` file is set up in the root directory:
```env
DB_USER=your_user
DB_HOST=localhost
DB_NAME=your_db
DB_PASSWORD=your_password
DB_PORT=5432
```

2. Install dependencies and run the server:
```bash
npm install
npm start
```

3. Simply open `index.html` in any web browser and start querying!

## Tech Stack
- **Node.js & Express:** For the lightweight backend API
- **pg (Node-Postgres):** For safe and efficient database execution
- **Axios:** For handling REST requests internally to the LLM
- **Ollama:** For local AI inferences (`deepseek-coder:6.7b` model)
- **Vanilla HTML/CSS/JS:** For a fast, dependency-free frontend

## License
MIT
