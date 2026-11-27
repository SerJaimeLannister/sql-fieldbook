# SQL Fieldbook

A local SQL workbench and lesson reader for **SQLite**, **PostgreSQL**, and **MariaDB**. Practice on the same small library dataset in three real database engines, or bring your own exercises.

![SQL Fieldbook showing a JOIN lesson, its query, and results](docs/workbench.png)

## Start reading

Requires Node.js **24.10 or later**.

```sh
git clone https://github.com/SerJaimeLannister/sql-fieldbook.git
cd sql-fieldbook
./run.sh
```

The launcher installs npm dependencies on first run. Open **http://127.0.0.1:4173**. SQLite needs no separate database install. Click **Load sample data**, choose a chapter, then **Put example in editor**. Run it with **Ctrl/⌘ + Enter**. Click a table to preview up to 100 rows, or export the displayed query results as CSV. If you don't have a POSIX shell, use `npm ci` followed by `npm start`.

## Add the other engines

| Engine | Setup |
| --- | --- |
| PostgreSQL | Install [`minipg`](https://github.com/progrium/minipg/releases) on `PATH`, or start with `MINIPG=/absolute/path/to/minipg npm start`. |
| MariaDB | Build [`minimariadb`](https://github.com/SerJaimeLannister/minimariadb-lite) following its README. Put the executable on `PATH` or start with `MINIMARIADB=/absolute/path/to/minimariadb npm start`. |

Select the engine in the workbench; Fieldbook starts its practice instance on demand. MiniPG and MiniMariaDB have their own platform and hypervisor requirements. If you already have a disposable practice database, you can use it instead:

```sh
FIELDBOOK_POSTGRES_URL='postgres://learner:password@127.0.0.1:5432/practice' \
FIELDBOOK_MARIADB_URL='mysql://learner:password@127.0.0.1:3306/practice' \
npm start
```

The engines do not share data. Load the library sample in each to compare dialects. By default, local practice databases live under `.fieldbook/`; set `FIELDBOOK_DATA` to use a separate workspace. Set `PORT` to change the web port.

## Make your own book

1. Click **Copy AI prompt**, fill in the brackets, and give it to an AI of your choice.
2. Paste the returned JSON in **Import book**, or save it as a `.json` file and select it.
3. Read the chapters, load examples into the editor, and run only the SQL you've reviewed.

Books are saved in the current browser, not uploaded. The app makes no AI calls and does not render imported HTML. Write books by hand using the same format:

```json
{
  "version": 1,
  "title": "A tiny SQL book",
  "lessons": [
    {
      "title": "Say hello",
      "body": "Run the query. Try changing the message.",
      "sql": "SELECT 'Hello' AS message;"
    }
  ]
}
```

`sql` is optional. It can also be an object keyed by `sqlite`, `postgres`, and `mariadb` for dialect-specific examples.

## Scope

Fieldbook is a single-user, loopback-only practice tool, not a hosted database console or a sandbox for untrusted SQL. Statements can change or delete data. Don't connect it to production or expose it to a network. The editor runs one statement at a time; PostgreSQL and MariaDB sessions do not persist between runs. The grid displays at most 500 rows; add `LIMIT` to keep large experiments cheap.

Run `npm test` for SQLite, book validation, and HTTP tests. The suite also exercises PostgreSQL and MariaDB when their URL variables are set, or when `TEST_MINIPG=1` / `TEST_MINIMARIADB=1` is set with the respective executable available. Use only disposable databases for these tests.
