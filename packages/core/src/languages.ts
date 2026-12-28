import type { Language } from '@codemark/contracts';

/** A task without a language is a Python task. */
export const languageOf = (task: { language?: Language | undefined }): Language =>
  task.language ?? 'python';

/**
 * Runs an SQL solution in Python's SQLite, in the browser and in the server sandbox alike. The
 * student's SQL is the program's first argument, never a part of its text, and the test's tables
 * come on standard input. It prints one line for each row, with | between the columns.
 */
export const SQL_PROGRAM = String.raw`
import re, sqlite3, sys
db = sqlite3.connect(":memory:", isolation_level=None)

def show(value):
    if value is None:
        return "NULL"
    if isinstance(value, float):
        # SQLite versions add decimals up differently, and a long sum shows it from the 14th digit on
        # + 0.0 turns -0.0 into 0.0
        return format(value + 0.0 if value.is_integer() else float(format(value, ".12g")), ".15g")
    return value.hex() if isinstance(value, bytes) else str(value)

def statements(sql):
    part = ""
    for piece in re.split("(;)", sql):
        part += piece
        if piece == ";" and sqlite3.complete_statement(part):
            yield part
            part = ""
    if part.strip():
        yield part

def run(sql, name, out):
    try:
        for statement in statements(sql):
            for row in db.execute(statement):
                if out:
                    print("|".join(map(show, row)))
    except sqlite3.Error as error:
        sys.exit(f"{name}: {error}")

run(sys.stdin.read(), "The test's tables are wrong", False)
run(sys.argv[1], "SQL error", True)
`;
