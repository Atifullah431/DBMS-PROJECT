"""
StudentHub Integration System
Flask + MySQL backend with SQL JOIN operations across:
  - students
  - courses
  - enrollments  (junction table: student ↔ course)
"""

from flask import Flask, request, jsonify, render_template
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error
import os

app = Flask(__name__)
CORS(app)

# ── DB Config ─────────────────────────────────────────────────────────────────
DB_CONFIG = {
    'host':     os.getenv('DB_HOST',     'localhost'),
    'user':     os.getenv('DB_USER',     'root'),
    'password': os.getenv('DB_PASSWORD', 'Atifkhan@27306'),
    'database': os.getenv('DB_NAME',     'student_integration_db'),
}

def get_db():
    return mysql.connector.connect(**DB_CONFIG)

def row(cursor):
    return cursor.fetchone()

def rows(cursor):
    return cursor.fetchall()

# ── Database Initialisation ───────────────────────────────────────────────────
def init_db():
    try:
        conn = mysql.connector.connect(
            host=DB_CONFIG['host'],
            user=DB_CONFIG['user'],
            password=DB_CONFIG['password'],
        )
        cur = conn.cursor()
        db = DB_CONFIG['database']
        cur.execute(f"CREATE DATABASE IF NOT EXISTS `{db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
        cur.execute(f"USE `{db}`")

        # ── students ──────────────────────────────────────────────────────
        cur.execute("""
        CREATE TABLE IF NOT EXISTS students (
            id              INT AUTO_INCREMENT PRIMARY KEY,
            student_id      VARCHAR(20)  UNIQUE NOT NULL,
            first_name      VARCHAR(50)  NOT NULL,
            last_name       VARCHAR(50)  NOT NULL,
            email           VARCHAR(100) UNIQUE NOT NULL,
            phone           VARCHAR(25),
            department      VARCHAR(100),
            enrollment_year INT,
            gpa             DECIMAL(3,2),
            status          ENUM('active','inactive','graduated') DEFAULT 'active',
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )""")

        # ── courses ───────────────────────────────────────────────────────
        cur.execute("""
        CREATE TABLE IF NOT EXISTS courses (
            id          INT AUTO_INCREMENT PRIMARY KEY,
            course_code VARCHAR(20)  UNIQUE NOT NULL,
            title       VARCHAR(150) NOT NULL,
            department  VARCHAR(100),
            credits     INT DEFAULT 3,
            instructor  VARCHAR(100),
            capacity    INT DEFAULT 30,
            schedule    VARCHAR(100),
            status      ENUM('active','inactive') DEFAULT 'active',
            created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )""")

        # ── enrollments (junction table with extra fields) ─────────────
        cur.execute("""
        CREATE TABLE IF NOT EXISTS enrollments (
            id          INT AUTO_INCREMENT PRIMARY KEY,
            student_id  INT NOT NULL,
            course_id   INT NOT NULL,
            grade       VARCHAR(5),
            grade_points DECIMAL(3,2),
            semester    VARCHAR(20),
            status      ENUM('enrolled','completed','dropped','failed') DEFAULT 'enrolled',
            enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_enrollment (student_id, course_id, semester),
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (course_id)  REFERENCES courses(id)  ON DELETE CASCADE
        )""")

        conn.commit()
        print("✅  Database initialised successfully.")
    except Error as e:
        print(f"❌  DB init error: {e}")
    finally:
        if conn.is_connected():
            cur.close(); conn.close()

# ── Helpers ───────────────────────────────────────────────────────────────────
def serial(obj):
    """Make a dict JSON-safe (dates → strings, Decimal → float)."""
    import decimal, datetime
    out = {}
    for k, v in obj.items():
        if isinstance(v, decimal.Decimal):
            out[k] = float(v)
        elif isinstance(v, (datetime.datetime, datetime.date)):
            out[k] = v.isoformat()
        else:
            out[k] = v
    return out

def ok(data=None, **kw):
    body = {'success': True}
    if data is not None:
        body['data'] = data
    body.update(kw)
    return jsonify(body)

def err(msg, code=400):
    return jsonify({'success': False, 'error': msg}), code

# ═══════════════════════════════════════════════════════════════════════════════
#  FRONTEND
# ═══════════════════════════════════════════════════════════════════════════════
@app.route('/')
def index():
    return render_template('index.html')

# ═══════════════════════════════════════════════════════════════════════════════
#  DASHBOARD  /api/dashboard
# ═══════════════════════════════════════════════════════════════════════════════
@app.route('/api/dashboard')
def dashboard():
    try:
        conn = get_db(); cur = conn.cursor(dictionary=True)

        cur.execute("""
            SELECT
                (SELECT COUNT(*) FROM students) AS total_students,
                (SELECT COUNT(*) FROM students WHERE status='active') AS active_students,
                (SELECT COUNT(*) FROM courses  WHERE status='active') AS total_courses,
                (SELECT COUNT(*) FROM enrollments WHERE status='enrolled') AS total_enrollments,
                (SELECT ROUND(AVG(gpa),2) FROM students WHERE gpa IS NOT NULL) AS avg_gpa,
                (SELECT COUNT(*) FROM enrollments WHERE status='completed') AS completed_enrollments
        """)
        stats = serial(cur.fetchone())

        # Top 5 most enrolled courses  ─ JOIN courses ↔ enrollments
        cur.execute("""
            SELECT c.course_code, c.title, c.department,
                   COUNT(e.id) AS enrolled_count
            FROM courses c
            LEFT JOIN enrollments e ON c.id = e.course_id AND e.status = 'enrolled'
            GROUP BY c.id
            ORDER BY enrolled_count DESC
            LIMIT 5
        """)
        stats['top_courses'] = [serial(r) for r in cur.fetchall()]

        # Recent enrollments  ─ 3-way JOIN students + enrollments + courses
        cur.execute("""
            SELECT s.first_name, s.last_name, s.student_id AS sid,
                   c.course_code, c.title AS course_title,
                   e.semester, e.status AS enroll_status,
                   e.enrolled_at
            FROM enrollments e
            JOIN students s ON e.student_id = s.id
            JOIN courses  c ON e.course_id  = c.id
            ORDER BY e.enrolled_at DESC
            LIMIT 6
        """)
        stats['recent_enrollments'] = [serial(r) for r in cur.fetchall()]

        return ok(stats)
    except Error as e:
        return err(str(e), 500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

# ═══════════════════════════════════════════════════════════════════════════════
#  STUDENTS
# ═══════════════════════════════════════════════════════════════════════════════
@app.route('/api/students', methods=['GET'])
def list_students():
    try:
        search = request.args.get('search','')
        dept   = request.args.get('department','')
        status = request.args.get('status','')

        conn = get_db(); cur = conn.cursor(dictionary=True)

        # JOIN with enrollment count using LEFT JOIN + GROUP BY
        q = """
            SELECT s.*,
                   COUNT(DISTINCT e.id) AS total_enrollments,
                   COUNT(DISTINCT CASE WHEN e.status='enrolled' THEN e.id END) AS active_enrollments
            FROM students s
            LEFT JOIN enrollments e ON s.id = e.student_id
            WHERE 1=1
        """
        p = []
        if search:
            q += " AND (s.first_name LIKE %s OR s.last_name LIKE %s OR s.student_id LIKE %s OR s.email LIKE %s)"
            lk = f'%{search}%'; p += [lk,lk,lk,lk]
        if dept:
            q += " AND s.department=%s"; p.append(dept)
        if status:
            q += " AND s.status=%s"; p.append(status)
        q += " GROUP BY s.id ORDER BY s.created_at DESC"

        cur.execute(q, p)
        data = [serial(r) for r in cur.fetchall()]
        return ok(data, count=len(data))
    except Error as e:
        return err(str(e), 500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/students/<int:sid>', methods=['GET'])
def get_student(sid):
    try:
        conn = get_db(); cur = conn.cursor(dictionary=True)
        cur.execute("SELECT * FROM students WHERE id=%s", (sid,))
        s = cur.fetchone()
        if not s: return err('Student not found', 404)

        # Fetch enrolled courses via JOIN
        cur.execute("""
            SELECT e.id AS enrollment_id, e.grade, e.grade_points,
                   e.semester, e.status AS enroll_status, e.enrolled_at,
                   c.course_code, c.title, c.department AS course_dept,
                   c.credits, c.instructor
            FROM enrollments e
            JOIN courses c ON e.course_id = c.id
            WHERE e.student_id = %s
            ORDER BY e.enrolled_at DESC
        """, (sid,))
        enrollments = [serial(r) for r in cur.fetchall()]

        result = serial(s)
        result['enrollments'] = enrollments
        return ok(result)
    except Error as e:
        return err(str(e), 500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/students', methods=['POST'])
def create_student():
    try:
        d = request.get_json()
        for f in ['student_id','first_name','last_name','email']:
            if not d.get(f): return err(f'{f} is required')
        conn = get_db(); cur = conn.cursor()
        cur.execute("""
            INSERT INTO students
              (student_id,first_name,last_name,email,phone,department,enrollment_year,gpa,status)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, (d['student_id'],d['first_name'],d['last_name'],d['email'],
              d.get('phone'),d.get('department'),d.get('enrollment_year'),
              d.get('gpa'),d.get('status','active')))
        conn.commit()
        return ok(message='Student created', id=cur.lastrowid), 201
    except mysql.connector.IntegrityError:
        return err('Student ID or email already exists', 409)
    except Error as e:
        return err(str(e), 500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/students/<int:sid>', methods=['PUT'])
def update_student(sid):
    try:
        d = request.get_json()
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT id FROM students WHERE id=%s",(sid,))
        if not cur.fetchone(): return err('Student not found',404)
        cur.execute("""
            UPDATE students SET
              first_name=%s,last_name=%s,email=%s,phone=%s,
              department=%s,enrollment_year=%s,gpa=%s,status=%s
            WHERE id=%s
        """, (d['first_name'],d['last_name'],d['email'],d.get('phone'),
              d.get('department'),d.get('enrollment_year'),d.get('gpa'),
              d.get('status','active'),sid))
        conn.commit()
        return ok(message='Student updated')
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/students/<int:sid>', methods=['DELETE'])
def delete_student(sid):
    try:
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT id FROM students WHERE id=%s",(sid,))
        if not cur.fetchone(): return err('Student not found',404)
        cur.execute("DELETE FROM students WHERE id=%s",(sid,))
        conn.commit()
        return ok(message='Student deleted')
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

# ═══════════════════════════════════════════════════════════════════════════════
#  COURSES
# ═══════════════════════════════════════════════════════════════════════════════
@app.route('/api/courses', methods=['GET'])
def list_courses():
    try:
        search = request.args.get('search','')
        dept   = request.args.get('department','')
        conn = get_db(); cur = conn.cursor(dictionary=True)

        # JOIN enrollments to get live seat counts
        q = """
            SELECT c.*,
                   COUNT(DISTINCT e.id) AS enrolled_count,
                   (c.capacity - COUNT(DISTINCT CASE WHEN e.status='enrolled' THEN e.id END)) AS seats_left
            FROM courses c
            LEFT JOIN enrollments e ON c.id = e.course_id
            WHERE 1=1
        """
        p = []
        if search:
            q += " AND (c.title LIKE %s OR c.course_code LIKE %s OR c.instructor LIKE %s)"
            lk = f'%{search}%'; p += [lk,lk,lk]
        if dept:
            q += " AND c.department=%s"; p.append(dept)
        q += " GROUP BY c.id ORDER BY c.created_at DESC"

        cur.execute(q, p)
        data = [serial(r) for r in cur.fetchall()]
        return ok(data, count=len(data))
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/courses/<int:cid>', methods=['GET'])
def get_course(cid):
    try:
        conn = get_db(); cur = conn.cursor(dictionary=True)
        cur.execute("SELECT * FROM courses WHERE id=%s",(cid,))
        c = cur.fetchone()
        if not c: return err('Course not found',404)

        # Enrolled students via JOIN
        cur.execute("""
            SELECT e.id AS enrollment_id, e.grade, e.grade_points,
                   e.semester, e.status AS enroll_status,
                   s.student_id AS sid, s.first_name, s.last_name,
                   s.email, s.department AS student_dept
            FROM enrollments e
            JOIN students s ON e.student_id = s.id
            WHERE e.course_id = %s
            ORDER BY s.last_name, s.first_name
        """, (cid,))
        students = [serial(r) for r in cur.fetchall()]
        result = serial(c); result['students'] = students
        return ok(result)
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/courses', methods=['POST'])
def create_course():
    try:
        d = request.get_json()
        for f in ['course_code','title']:
            if not d.get(f): return err(f'{f} is required')
        conn = get_db(); cur = conn.cursor()
        cur.execute("""
            INSERT INTO courses
              (course_code,title,department,credits,instructor,capacity,schedule,status)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
        """, (d['course_code'],d['title'],d.get('department'),
              d.get('credits',3),d.get('instructor'),d.get('capacity',30),
              d.get('schedule'),d.get('status','active')))
        conn.commit()
        return ok(message='Course created', id=cur.lastrowid), 201
    except mysql.connector.IntegrityError:
        return err('Course code already exists',409)
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/courses/<int:cid>', methods=['PUT'])
def update_course(cid):
    try:
        d = request.get_json()
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT id FROM courses WHERE id=%s",(cid,))
        if not cur.fetchone(): return err('Course not found',404)
        cur.execute("""
            UPDATE courses SET title=%s,department=%s,credits=%s,
              instructor=%s,capacity=%s,schedule=%s,status=%s
            WHERE id=%s
        """, (d['title'],d.get('department'),d.get('credits',3),
              d.get('instructor'),d.get('capacity',30),
              d.get('schedule'),d.get('status','active'),cid))
        conn.commit()
        return ok(message='Course updated')
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/courses/<int:cid>', methods=['DELETE'])
def delete_course(cid):
    try:
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT id FROM courses WHERE id=%s",(cid,))
        if not cur.fetchone(): return err('Course not found',404)
        cur.execute("DELETE FROM courses WHERE id=%s",(cid,))
        conn.commit()
        return ok(message='Course deleted')
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

# ═══════════════════════════════════════════════════════════════════════════════
#  ENROLLMENTS  — the JOIN-heavy section
# ═══════════════════════════════════════════════════════════════════════════════
@app.route('/api/enrollments', methods=['GET'])
def list_enrollments():
    try:
        student_id = request.args.get('student_id','')
        course_id  = request.args.get('course_id','')
        semester   = request.args.get('semester','')
        status     = request.args.get('status','')
        search     = request.args.get('search','')
        conn = get_db(); cur = conn.cursor(dictionary=True)

        # Full 3-way JOIN: enrollments + students + courses
        q = """
            SELECT
                e.id,
                e.grade, e.grade_points, e.semester,
                e.status AS enroll_status, e.enrolled_at,
                s.id   AS student_db_id,
                s.student_id AS sid,
                s.first_name, s.last_name, s.email,
                s.department AS student_dept,
                c.id   AS course_db_id,
                c.course_code, c.title AS course_title,
                c.department AS course_dept,
                c.credits, c.instructor
            FROM enrollments e
            JOIN students s ON e.student_id = s.id
            JOIN courses  c ON e.course_id  = c.id
            WHERE 1=1
        """
        p = []
        if student_id: q += " AND e.student_id=%s"; p.append(student_id)
        if course_id:  q += " AND e.course_id=%s";  p.append(course_id)
        if semester:   q += " AND e.semester=%s";   p.append(semester)
        if status:     q += " AND e.status=%s";     p.append(status)
        if search:
            q += """ AND (s.first_name LIKE %s OR s.last_name LIKE %s
                         OR s.student_id LIKE %s OR c.title LIKE %s
                         OR c.course_code LIKE %s)"""
            lk = f'%{search}%'; p += [lk,lk,lk,lk,lk]
        q += " ORDER BY e.enrolled_at DESC"

        cur.execute(q,p)
        data = [serial(r) for r in cur.fetchall()]
        return ok(data, count=len(data))
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/enrollments', methods=['POST'])
def create_enrollment():
    try:
        d = request.get_json()
        for f in ['student_id','course_id']:
            if not d.get(f): return err(f'{f} is required')
        conn = get_db(); cur = conn.cursor(dictionary=True)

        # Validate student & course exist
        cur.execute("SELECT id FROM students WHERE id=%s",(d['student_id'],))
        if not cur.fetchone(): return err('Student not found',404)
        cur.execute("SELECT id,capacity FROM courses WHERE id=%s",(d['course_id'],))
        course = cur.fetchone()
        if not course: return err('Course not found',404)

        # Check seat availability using subquery
        cur.execute("""
            SELECT (c.capacity - COUNT(e.id)) AS seats_left
            FROM courses c
            LEFT JOIN enrollments e ON c.id=e.course_id AND e.status='enrolled'
            WHERE c.id=%s GROUP BY c.id
        """, (d['course_id'],))
        res = cur.fetchone()
        if res and res['seats_left'] is not None and res['seats_left'] <= 0:
            return err('Course is full — no seats available', 409)

        cur2 = conn.cursor()
        cur2.execute("""
            INSERT INTO enrollments (student_id,course_id,semester,status)
            VALUES (%s,%s,%s,%s)
        """, (d['student_id'],d['course_id'],
              d.get('semester','Fall 2024'),d.get('status','enrolled')))
        conn.commit()
        return ok(message='Enrollment created', id=cur2.lastrowid), 201
    except mysql.connector.IntegrityError:
        return err('Student is already enrolled in this course for this semester', 409)
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/enrollments/<int:eid>', methods=['PUT'])
def update_enrollment(eid):
    try:
        d = request.get_json()
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT id FROM enrollments WHERE id=%s",(eid,))
        if not cur.fetchone(): return err('Enrollment not found',404)
        cur.execute("""
            UPDATE enrollments
            SET grade=%s, grade_points=%s, semester=%s, status=%s
            WHERE id=%s
        """, (d.get('grade'),d.get('grade_points'),
              d.get('semester'),d.get('status','enrolled'),eid))
        conn.commit()
        return ok(message='Enrollment updated')
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/enrollments/<int:eid>', methods=['DELETE'])
def delete_enrollment(eid):
    try:
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT id FROM enrollments WHERE id=%s",(eid,))
        if not cur.fetchone(): return err('Enrollment not found',404)
        cur.execute("DELETE FROM enrollments WHERE id=%s",(eid,))
        conn.commit()
        return ok(message='Enrollment removed')
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

# ═══════════════════════════════════════════════════════════════════════════════
#  REPORTS  — advanced JOIN queries
# ═══════════════════════════════════════════════════════════════════════════════
@app.route('/api/reports/student-transcript/<int:sid>')
def student_transcript(sid):
    """Full transcript: student + all courses + grades via JOINs."""
    try:
        conn = get_db(); cur = conn.cursor(dictionary=True)
        cur.execute("SELECT * FROM students WHERE id=%s",(sid,))
        student = cur.fetchone()
        if not student: return err('Student not found',404)

        cur.execute("""
            SELECT c.course_code, c.title, c.credits, c.instructor,
                   e.grade, e.grade_points, e.semester, e.status AS enroll_status
            FROM enrollments e
            JOIN courses c ON e.course_id = c.id
            WHERE e.student_id = %s
            ORDER BY e.semester, c.course_code
        """, (sid,))
        courses = [serial(r) for r in cur.fetchall()]

        # Compute earned credits & CGPA
        completed = [c for c in courses if c['enroll_status']=='completed' and c['grade_points'] is not None]
        total_credits = sum(c['credits'] for c in completed)
        cgpa = round(sum(c['grade_points']*c['credits'] for c in completed)/total_credits,2) if total_credits else None

        return ok({
            'student': serial(student),
            'courses': courses,
            'total_credits': total_credits,
            'cgpa': cgpa
        })
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/reports/course-roster/<int:cid>')
def course_roster(cid):
    """Course + all enrolled students via JOIN."""
    try:
        conn = get_db(); cur = conn.cursor(dictionary=True)
        cur.execute("SELECT * FROM courses WHERE id=%s",(cid,))
        course = cur.fetchone()
        if not course: return err('Course not found',404)

        cur.execute("""
            SELECT s.student_id AS sid, s.first_name, s.last_name,
                   s.email, s.department,
                   e.grade, e.grade_points, e.semester, e.status AS enroll_status
            FROM enrollments e
            JOIN students s ON e.student_id = s.id
            WHERE e.course_id = %s
            ORDER BY s.last_name, s.first_name
        """, (cid,))
        students = [serial(r) for r in cur.fetchall()]
        result = serial(course); result['students'] = students
        return ok(result)
    except Error as e:
        return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

# ── Lookup helpers ────────────────────────────────────────────────────────────
@app.route('/api/meta/departments')
def departments():
    try:
        conn = get_db(); cur = conn.cursor()
        cur.execute("""
            SELECT DISTINCT department FROM (
                SELECT department FROM students WHERE department IS NOT NULL
                UNION
                SELECT department FROM courses  WHERE department IS NOT NULL
            ) d ORDER BY department
        """)
        return ok([r[0] for r in cur.fetchall()])
    except Error as e: return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

@app.route('/api/meta/semesters')
def semesters():
    try:
        conn = get_db(); cur = conn.cursor()
        cur.execute("SELECT DISTINCT semester FROM enrollments WHERE semester IS NOT NULL ORDER BY semester")
        return ok([r[0] for r in cur.fetchall()])
    except Error as e: return err(str(e),500)
    finally:
        if conn.is_connected(): cur.close(); conn.close()

if __name__ == '__main__':
    init_db()
    app.run(debug=True, host='0.0.0.0', port=5000)