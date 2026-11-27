export const engines = ['sqlite', 'postgres', 'mariadb'];
export const starter = {
  version: 1,
  title: 'The library shelf',
  lessons: [
    { title: '01 · Read a table', body: 'Use Load sample data to create a small library in the current engine. Run this query, then change the year to 1960. What changed?', sql: 'SELECT title, published\nFROM books\nWHERE published >= 1968\nORDER BY published;' },
    { title: '02 · Join two tables', body: 'The books table stores an author ID, not a name. A JOIN follows that ID to the authors table.\n\nTry replacing the JOIN with a LEFT JOIN. When would the results differ?', sql: 'SELECT b.title, a.name AS author\nFROM books AS b\nJOIN authors AS a ON a.id = b.author_id\nORDER BY b.title;' },
    { title: '03 · Count by author', body: 'GROUP BY makes one group per author. COUNT counts the books in each group. Try keeping only groups with more than one book using HAVING.', sql: 'SELECT a.name, COUNT(b.id) AS book_count\nFROM authors AS a\nLEFT JOIN books AS b ON a.id = b.author_id\nGROUP BY a.id, a.name\nORDER BY book_count DESC, a.name;' },
    { title: '04 · Compare dialects', body: 'Run this chapter on each engine. The examples all inspect table structure, but the spelling and result columns differ. Which tells you whether a column can hold NULL?', sql: { sqlite: 'PRAGMA table_info(books);', postgres: "SELECT column_name, data_type, is_nullable\nFROM information_schema.columns\nWHERE table_schema = current_schema() AND table_name = 'books'\nORDER BY ordinal_position;", mariadb: 'SHOW COLUMNS FROM books;' } }
  ]
};

export const prompt = `Create a personalized SQL Fieldbook for me.
My experience: [beginner / intermediate / advanced]
Topic or dataset I like: [fill in]
What I want to learn: [fill in]

Return only valid JSON (no Markdown fences, HTML, or JavaScript) using this format:
{"version":1,"title":"My SQL fieldbook","lessons":[{"title":"First exercise","body":"Explain the idea and give me one task to try.","sql":"SELECT 1;"}]}

Write 4–8 short lessons in increasing difficulty. The body is plain text; separate paragraphs with blank lines. Each lesson may omit sql, give one runnable SQL statement as a string, or give engine-specific statements as an object with keys sqlite, postgres, and mariadb. If a new dataset is needed, put each setup statement in its own lesson, in execution order. Alternatively use the built-in sample: authors(id, name) and books(id, author_id, title, published). Tell me to click Load sample data on each engine before using those tables. Do not require visiting external sites or accessing production databases. Save the JSON as a .json file and import it into SQL Fieldbook.`;

export function parseBook(text) {
  if (text.length > 262144) throw new Error('Books must be under 256 KB.');
  const book = JSON.parse(text);
  const valid = (value, max) => typeof value === 'string' && value.trim() && value.length <= max;
  if (book?.version !== 1 || !valid(book.title, 160) || !Array.isArray(book.lessons) || !book.lessons.length || book.lessons.length > 60) {
    throw new Error('A book needs version 1, a title, and 1–60 lessons.');
  }
  for (const lesson of book.lessons) {
    if (!valid(lesson?.title, 160) || !valid(lesson.body, 12000)) throw new Error('Every lesson needs a title and plain-text body.');
    const sql = lesson.sql;
    if (sql === undefined || valid(sql, 50000)) continue;
    if (!sql || typeof sql !== 'object' || Array.isArray(sql) || !Object.keys(sql).length ||
      !Object.entries(sql).every(([key, value]) => engines.includes(key) && valid(value, 50000))) {
      throw new Error('Lesson SQL must be a statement or a map of engine names to statements.');
    }
  }
  return book;
}
