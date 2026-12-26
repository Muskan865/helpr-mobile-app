const validate = require('../utils/validation');

function workerDetails(body) {
  return {
    profession: validate.oneOf(body?.profession, 'Profession', validate.PROFESSIONS),
    skills: validate.text(body?.skills, 'Skills', 500),
    experienceYears: validate.integer(body?.experience_years, 'Experience years', 0, 80),
  };
}

// Creates the worker row, or updates it if the user already has one. Call
// inside a transaction: the user row is locked so retries can't add two rows.
async function saveWorkerDetails(tx, userId, details) {
  await tx.request().input('userId', userId)
    .query('SELECT id FROM users WHERE id = @userId FOR UPDATE');
  const existing = await tx.request().input('userId', userId)
    .query('SELECT id FROM worker WHERE user_id = @userId');

  const request = tx.request()
    .input('userId', userId)
    .input('profession', details.profession)
    .input('skills', details.skills)
    .input('experienceYears', details.experienceYears);

  if (existing.recordset.length > 0) {
    await request.query(`
      UPDATE worker
      SET profession = @profession, skills = @skills, experience_years = @experienceYears
      WHERE user_id = @userId
    `);
    return existing.recordset[0].id;
  }

  const inserted = await request.query(`
    INSERT INTO worker (user_id, profession, skills, experience_years)
    VALUES (@userId, @profession, @skills, @experienceYears)
  `);
  return inserted.insertId;
}

module.exports = { workerDetails, saveWorkerDetails };
