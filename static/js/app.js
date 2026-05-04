/* ── StudentHub Integration System — Frontend ────────────────────────
   All API calls hit the Flask backend which uses SQL JOINs to serve
   data from students, courses, and enrollments tables.
──────────────────────────────────────────────────────────────────── */
const API = 'http://localhost:5000/api';
const App = {
  _timers: {},
  _delCb: null,

  // ── Navigation ────────────────────────────────────────────────────
  go(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`page-${page}`).classList.add('active');
    const btn = document.querySelector(`[data-page="${page}"]`);
    if (btn) btn.classList.add('active');

    const loaders = {
      dashboard:   () => this.loadDashboard(),
      students:    () => this.loadStudents(),
      courses:     () => this.loadCourses(),
      enrollments: () => this.loadEnrollments(),
      'add-student': () => this.prepStudentForm(),
      'add-course':  () => this.prepCourseForm(),
      enroll:      () => this.prepEnrollForm(),
    };
    loaders[page]?.();
  },

  debounce(key, fn) {
    clearTimeout(this._timers[key]);
    this._timers[key] = setTimeout(() => fn.call(this), 320);
  },

  // ── Dashboard (JOIN-powered) ───────────────────────────────────────
  async loadDashboard() {
    const res = await this.api('/dashboard');
    if (!res.success) return;
    const d = res.data;

    this.count('k-students',    d.total_students   || 0);
    this.count('k-courses',     d.total_courses    || 0);
    this.count('k-enrollments', d.total_enrollments|| 0);
    document.getElementById('k-active-s').textContent  = `${d.active_students || 0} active`;
    document.getElementById('k-completed').textContent = `${d.completed_enrollments || 0} completed`;
    document.getElementById('k-gpa').textContent       = d.avg_gpa ? parseFloat(d.avg_gpa).toFixed(2) : '—';

    // Top courses bar chart
    const tc = document.getElementById('top-courses');
    const max = Math.max(...(d.top_courses||[]).map(c=>c.enrolled_count),1);
    tc.innerHTML = (d.top_courses||[]).length ? d.top_courses.map(c => `
      <div class="course-bar">
        <div class="cb-top">
          <span class="cb-name">${c.course_code} — ${c.title}</span>
          <span class="cb-count">${c.enrolled_count} enrolled</span>
        </div>
        <div class="cb-bar-track">
          <div class="cb-bar-fill" style="width:${Math.round(c.enrolled_count/max*100)}%"></div>
        </div>
      </div>
    `).join('') : '<p style="padding:18px;color:var(--text-3)">No course data yet.</p>';

    // Recent enrollments (3-way JOIN result)
    const re = document.getElementById('recent-enrollments');
    re.innerHTML = (d.recent_enrollments||[]).length ? d.recent_enrollments.map(e => `
      <div class="re-row">
        <div class="re-avatar">${e.first_name[0]}${e.last_name[0]}</div>
        <div class="re-info">
          <div class="re-name">${e.first_name} ${e.last_name} <span style="color:var(--text-3);font-weight:400">(${e.sid})</span></div>
          <div class="re-course">${e.course_code} · ${e.course_title} · ${e.semester||'—'}</div>
        </div>
        <span class="badge b-${e.enroll_status}">${e.enroll_status}</span>
      </div>
    `).join('') : '<p style="padding:18px;color:var(--text-3)">No enrollments yet.</p>';
  },

  count(id, target) {
    const el = document.getElementById(id);
    let cur = 0;
    const step = Math.ceil(target/25);
    const t = setInterval(() => {
      cur = Math.min(cur + step, target);
      el.textContent = cur;
      if (cur >= target) clearInterval(t);
    }, 28);
  },

  // ── Students ──────────────────────────────────────────────────────
  async loadStudents() {
    const params = new URLSearchParams({
      search: v('s-search'), status: v('s-status'), department: v('s-dept')
    });
    const res = await this.api(`/students?${params}`);
    const tbody = document.getElementById('s-tbody');
    if (!res.success) { tbody.innerHTML = err7('Error: ' + res.error); return; }
    await this.fillDeptFilter('s-dept', '/meta/departments');

    if (!res.data.length) { tbody.innerHTML = '<tr><td colspan="7" class="tbl-empty">No students found</td></tr>'; return; }

    tbody.innerHTML = res.data.map(s => `
      <tr>
        <td><span class="mono">${s.student_id}</span></td>
        <td>
          <div style="display:flex;align-items:center;gap:8px">
            <div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,var(--violet),var(--teal));
              display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:white;flex-shrink:0">
              ${s.first_name[0]}${s.last_name[0]}
            </div>
            ${s.first_name} ${s.last_name}
          </div>
        </td>
        <td>${s.department || '<span style="color:var(--text-3)">—</span>'}</td>
        <td>${s.gpa !== null ? `<strong>${parseFloat(s.gpa).toFixed(2)}</strong>` : '<span style="color:var(--text-3)">—</span>'}</td>
        <td>
          <span style="font-family:var(--mono);font-size:12px;color:var(--sky)">${s.active_enrollments}</span>
          <span style="color:var(--text-3);font-size:11px"> / ${s.total_enrollments} total</span>
        </td>
        <td><span class="badge b-${s.status}">${s.status}</span></td>
        <td>
          <div class="act-wrap">
            <button class="act-btn view" onclick="App.viewStudent(${s.id})" title="View">👁</button>
            <button class="act-btn" onclick="App.editStudent(${s.id})" title="Edit">✏️</button>
            <button class="act-btn del" onclick="App.confirmDel('Student',${s.id},'student')" title="Delete">🗑</button>
          </div>
        </td>
      </tr>
    `).join('');
    document.getElementById('s-count').textContent = `${res.data.length} student${res.data.length!==1?'s':''}`;
  },

  async viewStudent(id) {
    const res = await this.api(`/students/${id}`);
    if (!res.success) return;
    const s = res.data;
    document.getElementById('drawer-title').textContent = `${s.first_name} ${s.last_name}`;
    document.getElementById('drawer-body').innerHTML = `
      <div class="d-section">
        <div class="d-section-title">Student Info</div>
        <div class="d-grid">
          <div class="d-field"><span class="d-label">Student ID</span><span class="d-value mono">${s.student_id}</span></div>
          <div class="d-field"><span class="d-label">Email</span><span class="d-value">${s.email}</span></div>
          <div class="d-field"><span class="d-label">Phone</span><span class="d-value">${s.phone||'—'}</span></div>
          <div class="d-field"><span class="d-label">Department</span><span class="d-value">${s.department||'—'}</span></div>
          <div class="d-field"><span class="d-label">Year</span><span class="d-value">${s.enrollment_year||'—'}</span></div>
          <div class="d-field"><span class="d-label">GPA</span><span class="d-value">${s.gpa!==null?parseFloat(s.gpa).toFixed(2):'—'}</span></div>
          <div class="d-field"><span class="d-label">Status</span><span class="d-value"><span class="badge b-${s.status}">${s.status}</span></span></div>
        </div>
      </div>
      <div class="d-section">
        <div class="d-section-title">Enrolled Courses (${s.enrollments.length}) — via JOIN</div>
        ${s.enrollments.length ? `
        <table class="mini-tbl">
          <thead><tr><th>Code</th><th>Course</th><th>Credits</th><th>Semester</th><th>Grade</th><th>Status</th></tr></thead>
          <tbody>
          ${s.enrollments.map(e=>`
            <tr>
              <td class="mono">${e.course_code}</td>
              <td>${e.title}</td>
              <td>${e.credits}</td>
              <td>${e.semester||'—'}</td>
              <td>${e.grade||'—'}</td>
              <td><span class="badge b-${e.enroll_status}">${e.enroll_status}</span></td>
            </tr>
          `).join('')}
          </tbody>
        </table>` : '<p style="color:var(--text-3);font-size:12px">Not enrolled in any courses.</p>'}
      </div>
    `;
    document.getElementById('drawer-overlay').classList.add('open');
  },

  async editStudent(id) {
    const res = await this.api(`/students/${id}`);
    if (!res.success) return;
    const s = res.data;
    document.getElementById('as-id').value        = id;
    document.getElementById('as-sid').value       = s.student_id;
    document.getElementById('as-email').value     = s.email;
    document.getElementById('as-first').value     = s.first_name;
    document.getElementById('as-last').value      = s.last_name;
    document.getElementById('as-phone').value     = s.phone||'';
    document.getElementById('as-dept').value      = s.department||'';
    document.getElementById('as-year').value      = s.enrollment_year||'';
    document.getElementById('as-gpa').value       = s.gpa!==null?s.gpa:'';
    document.getElementById('as-status').value    = s.status;
    document.getElementById('as-sid').disabled    = true;
    document.getElementById('as-eyebrow').textContent = 'Edit Record';
    document.getElementById('as-title').textContent   = `${s.first_name} ${s.last_name}`;
    document.getElementById('as-btn').textContent     = 'Update Student';
    this.go('add-student');
  },

  prepStudentForm() {
    if (!document.getElementById('as-id').value) {
      document.getElementById('form-student').reset();
      document.getElementById('as-id').value = '';
      document.getElementById('as-sid').disabled = false;
      document.getElementById('as-eyebrow').textContent = 'New Record';
      document.getElementById('as-title').textContent   = 'Add Student';
      document.getElementById('as-btn').textContent     = 'Save Student';
    }
  },

  async submitStudent(e) {
    e.preventDefault();
    const id = document.getElementById('as-id').value;
    const btn = document.getElementById('as-btn');
    btn.disabled = true; btn.textContent = id ? 'Updating…' : 'Saving…';
    const body = {
      student_id: document.getElementById('as-sid').value,
      first_name: document.getElementById('as-first').value,
      last_name:  document.getElementById('as-last').value,
      email:      document.getElementById('as-email').value,
      phone:      document.getElementById('as-phone').value||null,
      department: document.getElementById('as-dept').value||null,
      enrollment_year: document.getElementById('as-year').value||null,
      gpa:    document.getElementById('as-gpa').value ? parseFloat(document.getElementById('as-gpa').value) : null,
      status: document.getElementById('as-status').value,
    };
    const res = await this.api(id?`/students/${id}`:'/students', id?'PUT':'POST', body);
    if (res.success) { this.toast(res.message,'ok'); this.go('students'); }
    else { this.toast(res.error||'Error','er'); }
    btn.disabled = false; btn.textContent = id ? 'Update Student' : 'Save Student';
  },

  // ── Courses ───────────────────────────────────────────────────────
  async loadCourses() {
    const params = new URLSearchParams({
      search: v('c-search'), department: v('c-dept')
    });
    const res = await this.api(`/courses?${params}`);
    const tbody = document.getElementById('c-tbody');
    if (!res.success) { tbody.innerHTML = err8('Error: '+res.error); return; }
    await this.fillDeptFilter('c-dept', '/meta/departments');

    if (!res.data.length) { tbody.innerHTML = '<tr><td colspan="8" class="tbl-empty">No courses found</td></tr>'; return; }

    tbody.innerHTML = res.data.map(c => {
      const seats = c.seats_left;
      const seatClass = seats>5?'seats-ok':seats>0?'seats-low':'seats-full';
      const seatLabel = seats<=0?'FULL':seats;
      return `
      <tr>
        <td><span class="mono">${c.course_code}</span></td>
        <td>${c.title}</td>
        <td>${c.department||'—'}</td>
        <td style="text-align:center"><span class="mono">${c.credits}</span></td>
        <td>${c.instructor||'—'}</td>
        <td><span class="${seatClass}">${seatLabel}</span><span style="color:var(--text-3);font-size:11px"> / ${c.capacity}</span></td>
        <td><span class="badge b-course-a">${c.status}</span></td>
        <td>
          <div class="act-wrap">
            <button class="act-btn view" onclick="App.viewCourse(${c.id})" title="Roster">👁</button>
            <button class="act-btn" onclick="App.editCourse(${c.id})" title="Edit">✏️</button>
            <button class="act-btn del" onclick="App.confirmDel('Course',${c.id},'course')" title="Delete">🗑</button>
          </div>
        </td>
      </tr>`;
    }).join('');
    document.getElementById('c-count').textContent = `${res.data.length} course${res.data.length!==1?'s':''}`;
  },

  async viewCourse(id) {
    const res = await this.api(`/courses/${id}`);
    if (!res.success) return;
    const c = res.data;
    document.getElementById('drawer-title').textContent = `${c.course_code} — ${c.title}`;
    document.getElementById('drawer-body').innerHTML = `
      <div class="d-section">
        <div class="d-section-title">Course Info</div>
        <div class="d-grid">
          <div class="d-field"><span class="d-label">Code</span><span class="d-value mono">${c.course_code}</span></div>
          <div class="d-field"><span class="d-label">Credits</span><span class="d-value">${c.credits}</span></div>
          <div class="d-field"><span class="d-label">Department</span><span class="d-value">${c.department||'—'}</span></div>
          <div class="d-field"><span class="d-label">Instructor</span><span class="d-value">${c.instructor||'—'}</span></div>
          <div class="d-field"><span class="d-label">Schedule</span><span class="d-value">${c.schedule||'—'}</span></div>
          <div class="d-field"><span class="d-label">Capacity</span><span class="d-value">${c.capacity}</span></div>
        </div>
      </div>
      <div class="d-section">
        <div class="d-section-title">Enrolled Students (${c.students.length}) — via JOIN</div>
        ${c.students.length ? `
        <table class="mini-tbl">
          <thead><tr><th>ID</th><th>Name</th><th>Semester</th><th>Grade</th><th>Status</th></tr></thead>
          <tbody>
          ${c.students.map(s=>`
            <tr>
              <td class="mono">${s.sid}</td>
              <td>${s.first_name} ${s.last_name}</td>
              <td>${s.semester||'—'}</td>
              <td>${s.grade||'—'}</td>
              <td><span class="badge b-${s.enroll_status}">${s.enroll_status}</span></td>
            </tr>
          `).join('')}
          </tbody>
        </table>` : '<p style="color:var(--text-3);font-size:12px">No students enrolled yet.</p>'}
      </div>
    `;
    document.getElementById('drawer-overlay').classList.add('open');
  },

  async editCourse(id) {
    const res = await this.api(`/courses/${id}`);
    if (!res.success) return;
    const c = res.data;
    document.getElementById('ac-id').value           = id;
    document.getElementById('ac-code').value         = c.course_code;
    document.getElementById('ac-title-inp').value    = c.title;
    document.getElementById('ac-dept').value         = c.department||'';
    document.getElementById('ac-credits').value      = c.credits;
    document.getElementById('ac-instructor').value   = c.instructor||'';
    document.getElementById('ac-capacity').value     = c.capacity;
    document.getElementById('ac-schedule').value     = c.schedule||'';
    document.getElementById('ac-status').value       = c.status;
    document.getElementById('ac-code').disabled      = true;
    document.getElementById('ac-eyebrow').textContent = 'Edit Record';
    document.getElementById('ac-title').textContent   = c.title;
    document.getElementById('ac-btn').textContent     = 'Update Course';
    this.go('add-course');
  },

  prepCourseForm() {
    if (!document.getElementById('ac-id').value) {
      document.getElementById('form-course').reset();
      document.getElementById('ac-id').value = '';
      document.getElementById('ac-code').disabled = false;
      document.getElementById('ac-eyebrow').textContent = 'New Record';
      document.getElementById('ac-title').textContent   = 'Add Course';
      document.getElementById('ac-btn').textContent     = 'Save Course';
    }
  },

  async submitCourse(e) {
    e.preventDefault();
    const id = document.getElementById('ac-id').value;
    const btn = document.getElementById('ac-btn');
    btn.disabled = true; btn.textContent = id?'Updating…':'Saving…';
    const body = {
      course_code: document.getElementById('ac-code').value,
      title:       document.getElementById('ac-title-inp').value,
      department:  document.getElementById('ac-dept').value||null,
      credits:     parseInt(document.getElementById('ac-credits').value)||3,
      instructor:  document.getElementById('ac-instructor').value||null,
      capacity:    parseInt(document.getElementById('ac-capacity').value)||30,
      schedule:    document.getElementById('ac-schedule').value||null,
      status:      document.getElementById('ac-status').value,
    };
    const res = await this.api(id?`/courses/${id}`:'/courses', id?'PUT':'POST', body);
    if (res.success) { this.toast(res.message,'ok'); this.go('courses'); }
    else { this.toast(res.error||'Error','er'); }
    btn.disabled = false; btn.textContent = id?'Update Course':'Save Course';
  },

  // ── Enrollments ───────────────────────────────────────────────────
  async loadEnrollments() {
    const params = new URLSearchParams({
      search: v('e-search'), status: v('e-status'), semester: v('e-sem')
    });
    const res = await this.api(`/enrollments?${params}`);
    const tbody = document.getElementById('e-tbody');
    if (!res.success) { tbody.innerHTML = err9('Error: '+res.error); return; }
    await this.fillSemesterFilter();

    if (!res.data.length) { tbody.innerHTML='<tr><td colspan="9" class="tbl-empty">No enrollments found</td></tr>'; return; }

    tbody.innerHTML = res.data.map(e => `
      <tr>
        <td>
          <div style="display:flex;align-items:center;gap:8px">
            <div style="width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,var(--violet),var(--sky));
              display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:800;color:white;flex-shrink:0">
              ${e.first_name[0]}${e.last_name[0]}
            </div>
            ${e.first_name} ${e.last_name}
          </div>
        </td>
        <td><span class="mono">${e.sid}</span></td>
        <td>${e.course_title}</td>
        <td><span class="mono">${e.course_code}</span></td>
        <td style="text-align:center"><span class="mono">${e.credits}</span></td>
        <td>${e.semester||'—'}</td>
        <td>${e.grade||'<span style="color:var(--text-3)">—</span>'}</td>
        <td><span class="badge b-${e.enroll_status}">${e.enroll_status}</span></td>
        <td>
          <div class="act-wrap">
            <button class="act-btn" onclick="App.editEnrollment(${e.id})" title="Edit">✏️</button>
            <button class="act-btn del" onclick="App.confirmDel('Enrollment',${e.id},'enrollment')" title="Remove">🗑</button>
          </div>
        </td>
      </tr>
    `).join('');
    document.getElementById('e-count').textContent = `${res.data.length} enrollment${res.data.length!==1?'s':''}`;
  },

  async prepEnrollForm() {
    if (!document.getElementById('en-id').value) {
      document.getElementById('form-enroll').reset();
      document.getElementById('en-id').value = '';
      document.getElementById('en-eyebrow').textContent = 'New Record';
      document.getElementById('en-title').textContent   = 'Enroll Student';
      document.getElementById('en-btn').textContent     = 'Save Enrollment';
    }
    // Populate student & course selects
    const [sr, cr] = await Promise.all([
      this.api('/students'), this.api('/courses')
    ]);
    if (sr.success) {
      document.getElementById('en-student').innerHTML =
        '<option value="">Select student…</option>' +
        sr.data.map(s=>`<option value="${s.id}">${s.first_name} ${s.last_name} (${s.student_id})</option>`).join('');
    }
    if (cr.success) {
      document.getElementById('en-course').innerHTML =
        '<option value="">Select course…</option>' +
        cr.data.map(c=>`<option value="${c.id}">${c.course_code} — ${c.title}</option>`).join('');
    }
  },

  async editEnrollment(id) {
    const res = await this.api('/enrollments?search=');
    if (!res.success) return;
    const e = res.data.find(x=>x.id===id);
    if (!e) return;
    await this.prepEnrollForm();
    document.getElementById('en-id').value       = id;
    document.getElementById('en-student').value  = e.student_db_id;
    document.getElementById('en-course').value   = e.course_db_id;
    document.getElementById('en-semester').value = e.semester||'';
    document.getElementById('en-status').value   = e.enroll_status;
    document.getElementById('en-grade').value    = e.grade||'';
    document.getElementById('en-gp').value       = e.grade_points!==null?e.grade_points:'';
    document.getElementById('en-student').disabled = true;
    document.getElementById('en-course').disabled  = true;
    document.getElementById('en-eyebrow').textContent = 'Edit Record';
    document.getElementById('en-title').textContent   = `${e.first_name} ${e.last_name} — ${e.course_code}`;
    document.getElementById('en-btn').textContent     = 'Update Enrollment';
    this.go('enroll');
  },

  async submitEnrollment(e) {
    e.preventDefault();
    const id = document.getElementById('en-id').value;
    const btn = document.getElementById('en-btn');
    btn.disabled = true; btn.textContent = id?'Updating…':'Saving…';
    const body = {
      student_id: document.getElementById('en-student').value,
      course_id:  document.getElementById('en-course').value,
      semester:   document.getElementById('en-semester').value||'Fall 2024',
      status:     document.getElementById('en-status').value,
      grade:      document.getElementById('en-grade').value||null,
      grade_points: document.getElementById('en-gp').value?parseFloat(document.getElementById('en-gp').value):null,
    };
    const res = await this.api(id?`/enrollments/${id}`:'/enrollments', id?'PUT':'POST', body);
    if (res.success) { this.toast(res.message,'ok'); this.go('enrollments'); }
    else { this.toast(res.error||'Error','er'); }
    btn.disabled = false; btn.textContent = id?'Update Enrollment':'Save Enrollment';
    // Re-enable disabled fields for next use
    document.getElementById('en-student').disabled = false;
    document.getElementById('en-course').disabled  = false;
  },

  // ── Delete ────────────────────────────────────────────────────────
  confirmDel(label, id, type) {
    document.getElementById('modal-msg').textContent =
      `Delete this ${label}? This cannot be undone.`;
    this._delCb = async () => {
      const endpoints = {student:'/students',course:'/courses',enrollment:'/enrollments'};
      const res = await this.api(`${endpoints[type]}/${id}`,'DELETE');
      this.closeModal();
      if (res.success) {
        this.toast(res.message,'ok');
        const reloaders = {student:()=>this.loadStudents(),course:()=>this.loadCourses(),enrollment:()=>this.loadEnrollments()};
        reloaders[type]?.();
      } else { this.toast(res.error||'Delete failed','er'); }
    };
    document.getElementById('overlay').classList.add('open');
    document.getElementById('confirm-del').onclick = this._delCb;
  },

  closeModal() { document.getElementById('overlay').classList.remove('open'); },
  closeDrawer(){ document.getElementById('drawer-overlay').classList.remove('open'); },

  // ── Filter helpers ────────────────────────────────────────────────
  async fillDeptFilter(selId, endpoint) {
    const res = await this.api(endpoint);
    if (!res.success) return;
    const sel = document.getElementById(selId);
    const cur = sel.value;
    sel.innerHTML = '<option value="">All Departments</option>' +
      res.data.map(d=>`<option value="${d}"${d===cur?' selected':''}>${d}</option>`).join('');
  },

  async fillSemesterFilter() {
    const res = await this.api('/meta/semesters');
    if (!res.success) return;
    const sel = document.getElementById('e-sem');
    const cur = sel.value;
    sel.innerHTML = '<option value="">All Semesters</option>' +
      res.data.map(s=>`<option value="${s}"${s===cur?' selected':''}>${s}</option>`).join('');
  },

  // ── API wrapper ───────────────────────────────────────────────────
  async api(path, method='GET', body=null) {
    try {
      const opts = { method, headers:{'Content-Type':'application/json'} };
      if (body) opts.body = JSON.stringify(body);
      const res = await fetch(`${API}${path}`, opts);
      return await res.json();
    } catch(e) {
      return { success: false, error: 'Cannot reach server. Is Flask running on :5000?' };
    }
  },

  // ── Toast ─────────────────────────────────────────────────────────
  toast(msg, type='ok') {
    const el = document.getElementById('toast');
    el.textContent = (type==='ok'?'✓  ':'✕  ') + msg;
    el.className = `toast ${type} show`;
    setTimeout(()=>el.classList.remove('show'), 3200);
  }
};

// helpers
const v = id => (document.getElementById(id)?.value||'').trim();
const err7 = m => `<tr><td colspan="7" class="tbl-empty" style="color:var(--red)">${m}</td></tr>`;
const err8 = m => `<tr><td colspan="8" class="tbl-empty" style="color:var(--red)">${m}</td></tr>`;
const err9 = m => `<tr><td colspan="9" class="tbl-empty" style="color:var(--red)">${m}</td></tr>`;

// Nav
document.querySelectorAll('.nav-btn').forEach(b =>
  b.addEventListener('click', () => App.go(b.dataset.page))
);

// Boot
App.loadDashboard();