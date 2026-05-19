const contentFile = document.getElementById("contentFile");
const contentInput = document.getElementById("contentInput");
const questionCountInput = document.getElementById("questionCount");
const timePerQuestionInput = document.getElementById("timePerQuestion");
const startBtn = document.getElementById("startBtn");
const setupMessage = document.getElementById("setupMessage");

const setupPanel = document.getElementById("setupPanel");
const quizPanel = document.getElementById("quizPanel");
const resultPanel = document.getElementById("resultPanel");

const progress = document.getElementById("progress");
const timer = document.getElementById("timer");
const questionText = document.getElementById("questionText");
const optionsContainer = document.getElementById("options");
const nextBtn = document.getElementById("nextBtn");

const scoreText = document.getElementById("scoreText");
const restartBtn = document.getElementById("restartBtn");

let quiz = [];
let currentIndex = 0;
let score = 0;
let currentSelection = null;
let countdown = 0;
let timerRef = null;

const STOP_WORDS = new Set([
  "the", "a", "an", "to", "is", "are", "was", "were", "in", "on", "at", "of",
  "for", "and", "or", "it", "this", "that", "as", "with", "by", "from", "be",
  "has", "have", "had", "will", "can", "may", "you", "your", "we", "they"
]);

startBtn.addEventListener("click", startQuizFromInput);
nextBtn.addEventListener("click", goToNextQuestion);
restartBtn.addEventListener("click", restartToSetup);

async function startQuizFromInput() {
  setupMessage.textContent = "";

  const pastedText = contentInput.value.trim();
  const file = contentFile.files?.[0];
  if (!pastedText && !file) {
    setupMessage.textContent = "Please upload a text file or paste content first.";
    return;
  }

  const requestedCount = clamp(toInteger(questionCountInput.value, 5), 1, 30);
  let generatedQuestions = [];

  if (pastedText) {
    generatedQuestions = parseTextInputQAQuestions(pastedText, requestedCount);
    if (generatedQuestions.length === 0) {
      generatedQuestions = parseStructuredQuestions(pastedText);
    }
    if (generatedQuestions.length === 0) {
      generatedQuestions = parseMessyTextQuestions(pastedText, requestedCount);
    }
    if (generatedQuestions.length === 0) {
      setupMessage.textContent = "Could not detect enough Q/A from text. Paste more content or clearer question/answer pairs.";
      return;
    }
  } else {
    generatedQuestions = await parseQuestionsFromFile(file, requestedCount);
  }

  if (generatedQuestions.length < 1) {
    setupMessage.textContent = "Could not create quiz questions from the provided content.";
    return;
  }

  quiz = shuffleArray(generatedQuestions).slice(0, requestedCount);
  currentIndex = 0;
  score = 0;

  setupPanel.classList.add("hidden");
  resultPanel.classList.add("hidden");
  quizPanel.classList.remove("hidden");

  renderQuestion();
}

function renderQuestion() {
  clearInterval(timerRef);
  currentSelection = null;
  nextBtn.disabled = true;

  const q = quiz[currentIndex];
  progress.textContent = `Question ${currentIndex + 1} / ${quiz.length}`;
  questionText.textContent = q.question;
  optionsContainer.innerHTML = "";

  q.options.forEach((option, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn";
    btn.textContent = `${String.fromCharCode(65 + idx)}. ${option}`;
    btn.addEventListener("click", () => {
      selectOption(idx);
    });
    optionsContainer.appendChild(btn);
  });

  const seconds = clamp(toInteger(timePerQuestionInput.value, 20), 5, 180);
  countdown = seconds;
  updateTimerText();

  timerRef = setInterval(() => {
    countdown -= 1;
    updateTimerText();
    if (countdown <= 0) {
      clearInterval(timerRef);
      lockQuestionAndReveal(false, true);
    }
  }, 1000);
}

function selectOption(index) {
  if (currentSelection !== null) {
    return;
  }

  currentSelection = index;
  nextBtn.disabled = false;
  lockQuestionAndReveal(index === quiz[currentIndex].correctIndex, false);
}

function lockQuestionAndReveal(isCorrect, timedOut) {
  clearInterval(timerRef);
  const correctIndex = quiz[currentIndex].correctIndex;
  const optionButtons = Array.from(optionsContainer.querySelectorAll(".option-btn"));

  optionButtons.forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === correctIndex) {
      btn.classList.add("correct");
    }
    if (!timedOut && idx === currentSelection && idx !== correctIndex) {
      btn.classList.add("incorrect");
    }
    if (!timedOut && idx === currentSelection) {
      btn.classList.add("selected");
    }
  });

  if (isCorrect) {
    score += 1;
  }
  nextBtn.disabled = false;
}

function goToNextQuestion() {
  if (currentSelection === null && countdown > 0) {
    return;
  }

  currentIndex += 1;
  if (currentIndex >= quiz.length) {
    finishQuiz();
    return;
  }
  renderQuestion();
}

function finishQuiz() {
  clearInterval(timerRef);
  quizPanel.classList.add("hidden");
  resultPanel.classList.remove("hidden");
  const percentage = Math.round((score / quiz.length) * 100);
  scoreText.textContent = `You scored ${score} out of ${quiz.length} (${percentage}%).`;
}

function restartToSetup() {
  clearInterval(timerRef);
  setupPanel.classList.remove("hidden");
  quizPanel.classList.add("hidden");
  resultPanel.classList.add("hidden");
  setupMessage.textContent = "";
  currentSelection = null;
}

async function getFileContent(file) {
  if (!file) {
    return "";
  }
  try {
    return await file.text();
  } catch (_err) {
    return "";
  }
}

async function parseQuestionsFromFile(file, requestedCount) {
  const fileName = file?.name?.toLowerCase() || "";

  if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls") || fileName.endsWith(".csv")) {
    return parseExcelQuestions(file);
  }

  const fileText = await getFileContent(file);
  if (fileName.endsWith(".json")) {
    return parseJsonQuestions(fileText);
  }

  const parsedQuestions = parseStructuredQuestions(fileText);
  if (parsedQuestions.length > 0) {
    return parsedQuestions;
  }

  return generateQuestionsFromParagraphs(fileText, requestedCount);
}

function parseTextInputQAQuestions(text, count) {
  const pairs = extractQAPairs(text);
  if (pairs.length === 0) {
    return [];
  }

  const answerPool = Array.from(new Set(pairs.map((pair) => pair.answer)));
  const questions = [];

  for (const pair of pairs) {
    const otherAnswers = shuffleArray(answerPool.filter((ans) => ans !== pair.answer));
    const distractors = otherAnswers.slice(0, 3);
    if (distractors.length === 0) {
      continue;
    }

    const options = shuffleArray([pair.answer, ...distractors]);
    const correctIndex = options.findIndex((option) => option === pair.answer);

    questions.push({
      question: pair.question,
      options,
      correctIndex
    });

    if (questions.length >= count * 2) {
      break;
    }
  }

  return questions;
}

function parseMessyTextQuestions(text, count) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const pairs = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const normalized = line.replace(/^\d+[\).:\-]\s*/, "");
    const hasQuestionMark = normalized.includes("?");
    const questionPrefix = /^(?:q|question)\s*[:\-]/i.test(normalized);
    if (!hasQuestionMark && !questionPrefix) {
      continue;
    }

    const question = normalizeQuestion(
      normalized.replace(/^(?:q|question)\s*[:\-]\s*/i, "")
    );

    let answer = "";
    for (let j = i + 1; j < Math.min(i + 4, lines.length); j += 1) {
      const candidate = lines[j];
      if (/^(?:q|question)\s*[:\-]/i.test(candidate) || candidate.includes("?")) {
        break;
      }
      answer = candidate.replace(/^(?:a|ans|answer)\s*[:\-]\s*/i, "").trim();
      if (answer) {
        break;
      }
    }

    if (question && answer) {
      pairs.push({ question, answer });
    }
    if (pairs.length >= count * 2) {
      break;
    }
  }

  if (pairs.length === 0) {
    return [];
  }

  return buildQuestionsFromPairs(pairs, count);
}

function extractQAPairs(text) {
  const lines = text.split(/\r?\n/);
  const pairs = [];

  let currentQuestion = "";
  let currentAnswer = "";

  const pushCurrent = () => {
    if (currentQuestion && currentAnswer) {
      pairs.push({
        question: normalizeQuestion(currentQuestion),
        answer: currentAnswer.trim()
      });
    }
    currentQuestion = "";
    currentAnswer = "";
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const inlineMatch = line.match(/^Q(?:uestion)?\s*[:\-]\s*(.+?)\s+A(?:nswer)?\s*[:\-]\s*(.+)$/i);
    if (inlineMatch) {
      pushCurrent();
      pairs.push({
        question: normalizeQuestion(inlineMatch[1]),
        answer: inlineMatch[2].trim()
      });
      continue;
    }

    const qMatch = line.match(/^Q(?:uestion)?\s*[:\-]\s*(.+)$/i);
    if (qMatch) {
      pushCurrent();
      currentQuestion = qMatch[1].trim();
      continue;
    }

    const aMatch = line.match(/^(?:A|Ans|Answer)\s*[:\-]\s*(.+)$/i);
    if (aMatch) {
      currentAnswer = aMatch[1].trim();
      pushCurrent();
      continue;
    }

    if (currentQuestion && !currentAnswer) {
      currentQuestion = `${currentQuestion} ${line}`.trim();
    }
  }

  pushCurrent();
  return pairs.filter((pair) => pair.question && pair.answer);
}

function buildQuestionsFromPairs(pairs, count) {
  const answerPool = Array.from(new Set(pairs.map((pair) => pair.answer).filter(Boolean)));
  const questions = [];

  for (const pair of pairs) {
    const otherAnswers = shuffleArray(answerPool.filter((ans) => ans !== pair.answer));
    const distractors = otherAnswers.slice(0, 3);
    const finalDistractors = fillDistractors(distractors, pair.answer, 3);

    const options = shuffleArray([pair.answer, ...finalDistractors]);
    const correctIndex = options.findIndex((option) => option === pair.answer);

    questions.push({
      question: pair.question,
      options,
      correctIndex
    });

    if (questions.length >= count * 2) {
      break;
    }
  }

  return questions;
}

function parseJsonQuestions(text) {
  try {
    const data = JSON.parse(text);
    const items = Array.isArray(data) ? data : Array.isArray(data.questions) ? data.questions : [];

    return items
      .map((item) => {
        const question = String(item.question || "").trim();
        let options = Array.isArray(item.options)
          ? item.options.map((opt) => String(opt).trim()).filter(Boolean)
          : [];
        const answerTextRaw = item.answer ? String(item.answer).trim() : "";
        let correctIndex = Number.isInteger(item.correctIndex) ? item.correctIndex : -1;

        if (options.length < 2 && answerTextRaw) {
          const distractors = fillDistractors([], answerTextRaw, 3);
          options = shuffleArray([answerTextRaw, ...distractors]);
          correctIndex = options.findIndex((opt) => opt.toLowerCase() === answerTextRaw.toLowerCase());
        }

        if (correctIndex < 0 && answerTextRaw) {
          const answerText = answerTextRaw.toLowerCase();
          correctIndex = options.findIndex((opt) => opt.toLowerCase() === answerText);
        }

        if (!question || options.length < 2 || correctIndex < 0 || correctIndex >= options.length) {
          return null;
        }

        return { question, options, correctIndex };
      })
      .filter(Boolean);
  } catch (_err) {
    return [];
  }
}

function fillDistractors(existingDistractors, answer, targetCount) {
  const result = [...existingDistractors];
  const fallbackPool = [
    "All of the above",
    "None of the above",
    "Not specified",
    "Unknown",
    "Other option",
    "Cannot be determined"
  ];

  for (const fallback of fallbackPool) {
    if (result.length >= targetCount) {
      break;
    }
    if (
      fallback.toLowerCase() !== String(answer).toLowerCase() &&
      !result.some((item) => item.toLowerCase() === fallback.toLowerCase())
    ) {
      result.push(fallback);
    }
  }

  let counter = 1;
  while (result.length < targetCount) {
    const candidate = `Option ${counter}`;
    counter += 1;
    if (candidate.toLowerCase() !== String(answer).toLowerCase()) {
      result.push(candidate);
    }
  }

  return result.slice(0, targetCount);
}

async function parseExcelQuestions(file) {
  if (typeof XLSX === "undefined") {
    return [];
  }

  try {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return [];
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

    return rows
      .map((row) => parseExcelRowToQuestion(row))
      .filter(Boolean);
  } catch (_err) {
    return [];
  }
}

function parseExcelRowToQuestion(row) {
  const question = pickRowValue(row, ["question", "q", "ques", "prompt"]);
  const answer = pickRowValue(row, ["answer", "correct", "correctanswer"]);
  const correctIndexRaw = pickRowValue(row, ["correctindex", "answerindex"]);

  const options = [
    pickRowValue(row, ["option1", "a", "opa", "choice1"]),
    pickRowValue(row, ["option2", "b", "opb", "choice2"]),
    pickRowValue(row, ["option3", "c", "opc", "choice3"]),
    pickRowValue(row, ["option4", "d", "opd", "choice4"]),
    pickRowValue(row, ["option5", "e", "ope", "choice5"]),
    pickRowValue(row, ["option6", "f", "opf", "choice6"])
  ].filter(Boolean);

  if (!question || options.length < 2) {
    if (!question || !answer) {
      return null;
    }
    const distractors = fillDistractors([], answer, 3);
    const autoOptions = shuffleArray([answer, ...distractors]);
    const autoCorrectIndex = autoOptions.findIndex((opt) => opt.toLowerCase() === String(answer).toLowerCase());
    return {
      question: normalizeQuestion(String(question)),
      options: autoOptions,
      correctIndex: autoCorrectIndex
    };
  }

  let correctIndex = -1;
  if (correctIndexRaw !== "") {
    const parsed = Number.parseInt(correctIndexRaw, 10);
    if (!Number.isNaN(parsed)) {
      correctIndex = parsed > 0 ? parsed - 1 : parsed;
    }
  }

  if (correctIndex < 0 && answer) {
    const normalizedAnswer = String(answer).trim().toLowerCase();
    correctIndex = options.findIndex((opt) => opt.toLowerCase() === normalizedAnswer);
  }

  if (correctIndex < 0 || correctIndex >= options.length) {
    return null;
  }

  return {
    question: normalizeQuestion(String(question)),
    options: options.map((opt) => String(opt).trim()),
    correctIndex
  };
}

function pickRowValue(row, aliases) {
  const entries = Object.entries(row || {});
  for (const [rawKey, value] of entries) {
    const key = String(rawKey).toLowerCase().replace(/[\s_-]/g, "");
    if (aliases.includes(key)) {
      return String(value || "").trim();
    }
  }
  return "";
}

function normalizeQuestion(question) {
  const clean = question.trim();
  if (!clean) {
    return clean;
  }
  return /[?.!]$/.test(clean) ? clean : `${clean}?`;
}

function parseStructuredQuestions(text) {
  const lines = text.split(/\r?\n/);
  const questions = [];
  let i = 0;

  while (i < lines.length) {
    const qLine = lines[i].trim();
    if (!/^Q\s*:/i.test(qLine)) {
      i += 1;
      continue;
    }

    const question = qLine.replace(/^Q\s*:/i, "").trim();
    const options = [];
    let answerIndex = -1;
    i += 1;

    while (i < lines.length && options.length < 6) {
      const line = lines[i].trim();
      const optionMatch = line.match(/^([A-F])\)\s*(.+)$/i);
      if (optionMatch) {
        options.push(optionMatch[2].trim());
        i += 1;
        continue;
      }
      const answerMatch = line.match(/^Answer\s*:\s*([A-F])/i);
      if (answerMatch) {
        answerIndex = answerMatch[1].toUpperCase().charCodeAt(0) - 65;
        i += 1;
        break;
      }
      if (/^Q\s*:/i.test(line)) {
        break;
      }
      i += 1;
    }

    if (question && options.length >= 2 && answerIndex >= 0 && answerIndex < options.length) {
      questions.push({ question, options, correctIndex: answerIndex });
    }
  }

  return questions;
}

function generateQuestionsFromParagraphs(text, count) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 30);

  const wordPool = Array.from(
    new Set(
      text
        .toLowerCase()
        .match(/[a-zA-Z]{4,}/g) || []
    )
  ).filter((w) => !STOP_WORDS.has(w));

  const generated = [];
  for (const sentence of sentences) {
    if (generated.length >= count * 2) {
      break;
    }

    const importantWords = sentence
      .match(/[A-Za-z]{4,}/g)
      ?.filter((w) => !STOP_WORDS.has(w.toLowerCase())) || [];

    if (importantWords.length === 0) {
      continue;
    }

    const answer = pickRandom(importantWords);
    if (!answer) {
      continue;
    }

    const blanked = sentence.replace(new RegExp(`\\b${escapeRegExp(answer)}\\b`, "i"), "_____");
    if (blanked === sentence) {
      continue;
    }

    const distractors = shuffleArray(
      wordPool.filter((w) => w !== answer.toLowerCase())
    ).slice(0, 3);

    if (distractors.length < 3) {
      continue;
    }

    const options = shuffleArray([answer, ...distractors]);
    const correctIndex = options.findIndex((opt) => opt.toLowerCase() === answer.toLowerCase());

    generated.push({
      question: `Fill in the blank: ${blanked}`,
      options: options.map(capitalizeFirst),
      correctIndex
    });
  }

  return generated;
}

function updateTimerText() {
  const mins = Math.floor(countdown / 60);
  const secs = countdown % 60;
  timer.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function toInteger(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? fallback : n;
}

function pickRandom(arr) {
  if (!arr.length) {
    return null;
  }
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function capitalizeFirst(word) {
  if (!word) {
    return word;
  }
  return word[0].toUpperCase() + word.slice(1);
}
