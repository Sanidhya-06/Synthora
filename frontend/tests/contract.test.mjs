import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FileEntrySchema,
  GenerationSchema,
  PlanDeltaSchema,
  PlanSchema,
  RequirementSchema,
  RouteSchema,
  SafePath,
} from '../src/contract/schema.ts'
import {
  ALLOWED_DEPS,
  ALLOWED_ROOTS,
  ALLOWED_SINGLE_FILES,
  LAYERS,
  LIMITS,
} from '../src/contract/constants.ts'
import { applyDelta } from '../src/contract/merge.ts'
import { AppError } from '../src/contract/errors.ts'
import { validateMergedPlan } from '../src/contract/validate.ts'

const planFixture = () => ({
  name: 'Shop',
  routes: [{ id: 'home', path: '/', component: 'src/routes/home.jsx' }],
  requirements: [{ id: 'browse-products', description: 'Show products', acceptanceCriterion: 'Products appear in a list.' }],
  filePaths: ['src/routes/home.jsx', 'src/router.routes.jsx'],
  dependencies: { react: '^19.2.8', 'react-router-dom': '^7.9.0' },
})

const generationFixture = () => ({
  plan: planFixture(),
  files: [
    { path: 'src/routes/home.jsx', content: 'export default function Home() {}' },
    { path: 'src/router.routes.jsx', content: 'export default []' },
  ],
})

const deltaFixture = () => ({
  requestedChange: 'Add a cart summary',
  affectedRequirements: ['checkout'],
  affectedRoutes: ['/cart'],
  affectedFiles: ['src/components/CartSummary.jsx'],
})

test('SafePath accepts files in every writable root and the allowed single file', () => {
  for (const path of [
    'src/routes/home.jsx',
    'src/components/Header.jsx',
    'src/hooks/useCart.js',
    'src/store/cart.js',
    'src/services/catalog.js',
    'src/components/theme.module.css',
    'src/router.routes.jsx',
  ]) {
    assert.equal(SafePath.safeParse(path).success, true, path)
  }
})

test('SafePath accepts only the exact allowed single-file exception', () => {
  for (const path of ALLOWED_SINGLE_FILES) {
    assert.equal(SafePath.safeParse(path).success, true, path)
  }
  assert.equal(SafePath.safeParse('src/router.routes.js').success, false)
  assert.equal(SafePath.safeParse('src/router.routes.jsx/extra.jsx').success, false)
})

test('SafePath rejects paths outside every writable root', () => {
  for (const path of [
    'src/pages/home.jsx',
    'srcX/routes/home.jsx',
    'public/logo.jsx',
    'package.jsx',
  ]) {
    assert.equal(
      ALLOWED_ROOTS.some((root) => path.startsWith(root))
        || ALLOWED_SINGLE_FILES.includes(path),
      false,
      `fixture should be outside the writable surface: ${path}`,
    )
    assert.equal(SafePath.safeParse(path).success, false, path)
  }
})

test('SafePath rejects traversal and malformed path segments', () => {
  for (const path of [
    'src/routes/../home.jsx',
    'src/routes/../../components/Card.jsx',
    'src/routes/./home.jsx',
    'src/routes//home.jsx',
    'src/routes/home.jsx/',
    ' src/routes/home.jsx',
    'src/routes/home.jsx ',
    'src/routes/home\0.jsx',
  ]) {
    assert.equal(SafePath.safeParse(path).success, false, path)
  }
})

test('SafePath rejects absolute paths, traversal, malformed paths, extensions, and immutable scaffold paths', () => {
  for (const path of [
    '/src/routes/home.jsx',
    'C:/src/routes/home.jsx',
    'src/routes/../App.jsx',
    'src/routes//home.jsx',
    'src/routes\\home.jsx',
    '',
    'src/routes/home.tsx',
    'src/components/ui/Button.jsx',
    'src/styles/global.css',
    'src/App.jsx',
    'package.json',
  ]) {
    assert.equal(SafePath.safeParse(path).success, false, path)
  }
})

test('SafePath rejects forbidden scaffold directories and unsupported extensions', () => {
  for (const path of [
    'src/components/ui/Button.jsx',
    'src/components/ui/nested/Card.jsx',
    'src/styles/tokens.module.css',
    'src/routes/home.tsx',
    'src/routes/home.css',
    'src/hooks/useCart.ts',
    'src/services/data.json',
  ]) {
    assert.equal(SafePath.safeParse(path).success, false, path)
  }
})

test('FileEntry enforces non-empty content, byte size, and line limits', () => {
  assert.equal(FileEntrySchema.safeParse({ path: 'src/routes/home.jsx', content: 'export default function Home() {}' }).success, true)
  assert.equal(FileEntrySchema.safeParse({ path: 'src/routes/home.jsx', content: '' }).success, false)
  assert.equal(FileEntrySchema.safeParse({
    path: 'src/routes/home.jsx',
    content: 'x'.repeat(LIMITS.MAX_FILE_BYTES),
  }).success, true)
  assert.equal(FileEntrySchema.safeParse({
    path: 'src/routes/home.jsx',
    content: 'x'.repeat(LIMITS.MAX_FILE_BYTES + 1),
  }).success, false)
  assert.equal(FileEntrySchema.safeParse({
    path: 'src/routes/home.jsx',
    content: 'é'.repeat(Math.floor(LIMITS.MAX_FILE_BYTES / 2) + 1),
  }).success, false)
  assert.equal(FileEntrySchema.safeParse({
    path: 'src/routes/home.jsx',
    content: Array(LIMITS.MAX_FILE_LINES).fill('x').join('\n'),
  }).success, true)
  assert.equal(FileEntrySchema.safeParse({
    path: 'src/routes/home.jsx',
    content: Array(LIMITS.MAX_FILE_LINES + 1).fill('x').join('\n'),
  }).success, false)
})

test('requirement and route schemas accept valid entries and reject missing or invalid fields', () => {
  assert.equal(RequirementSchema.safeParse({ id: 'checkout', description: 'Allow checkout', acceptanceCriterion: 'Order can be submitted.' }).success, true)
  assert.equal(RequirementSchema.safeParse({ id: ' ', description: 'Allow checkout', acceptanceCriterion: '' }).success, false)
  assert.equal(RouteSchema.safeParse({ id: 'home', path: '/', component: 'src/routes/home.jsx' }).success, true)
  assert.equal(RouteSchema.safeParse({ id: 'home', path: 'home', component: 'src/routes/home.jsx' }).success, false)
  assert.equal(RouteSchema.safeParse({ id: 'home', path: '/', component: 'src/App.jsx' }).success, false)
})

test('PlanSchema accepts the v1 plan shape and rejects missing description and unapproved dependencies', () => {
  assert.equal(PlanSchema.safeParse(planFixture()).success, true)
  const missingLabel = planFixture()
  delete missingLabel.name
  assert.equal(PlanSchema.safeParse(missingLabel).success, false)
  assert.equal(PlanSchema.safeParse({ ...planFixture(), dependencies: { react: '^20.0.0' } }).success, false)
  assert.equal(PlanSchema.safeParse({ ...planFixture(), dependencies: { leftPad: '1.0.0' } }).success, false)
})

test('PlanSchema accepts each whitelisted dependency only at its exact allowed version', () => {
  for (const [dependency, version] of Object.entries(ALLOWED_DEPS)) {
    assert.equal(
      PlanSchema.safeParse({
        ...planFixture(),
        dependencies: { [dependency]: version },
      }).success,
      true,
      `${dependency} at ${version}`,
    )
    assert.equal(
      PlanSchema.safeParse({
        ...planFixture(),
        dependencies: { [dependency]: `${version}-modified` },
      }).success,
      false,
      `${dependency} with a modified version`,
    )
  }
  assert.equal(PlanSchema.safeParse({ ...planFixture(), dependencies: {} }).success, true)
})

test('PlanSchema rejects duplicate identifiers, file paths, and route paths', () => {
  const duplicateRequirement = planFixture()
  duplicateRequirement.requirements.push({ ...duplicateRequirement.requirements[0] })
  assert.equal(PlanSchema.safeParse(duplicateRequirement).success, false)

  const duplicateRouteId = planFixture()
  duplicateRouteId.routes.push({
    ...duplicateRouteId.routes[0],
    path: '/another',
  })
  assert.equal(PlanSchema.safeParse(duplicateRouteId).success, false)

  const duplicateRoutePath = planFixture()
  duplicateRoutePath.routes.push({
    ...duplicateRoutePath.routes[0],
    id: 'another',
  })
  assert.equal(PlanSchema.safeParse(duplicateRoutePath).success, false)

  const duplicateFile = planFixture()
  duplicateFile.filePaths.push(duplicateFile.filePaths[0])
  assert.equal(PlanSchema.safeParse(duplicateFile).success, false)
})

test('GenerationSchema rejects duplicate paths and files that differ from the plan list', () => {
  const validGeneration = {
    plan: planFixture(),
    files: [
      { path: 'src/routes/home.jsx', content: 'export default function Home() {}' },
      { path: 'src/router.routes.jsx', content: 'export default []' },
    ],
  }
  assert.equal(GenerationSchema.safeParse(validGeneration).success, true)
  assert.equal(GenerationSchema.safeParse({ ...validGeneration, files: [...validGeneration.files, validGeneration.files[0]] }).success, false)
  assert.equal(GenerationSchema.safeParse({ ...validGeneration, files: [validGeneration.files[0]] }).success, false)
  assert.equal(GenerationSchema.safeParse({ ...validGeneration, files: [...validGeneration.files, { path: 'src/hooks/useCart.js', content: 'export {}' }] }).success, false)
})

test('GenerationSchema accepts a complete generation fixture and reports consistency issue paths', () => {
  const valid = generationFixture()
  assert.equal(GenerationSchema.safeParse(valid).success, true)

  const duplicate = GenerationSchema.safeParse({
    ...valid,
    files: [...valid.files, valid.files[0]],
  })
  assert.equal(duplicate.success, false)
  if (!duplicate.success) {
    assert.ok(duplicate.error.issues.some((issue) =>
      issue.code === 'custom' && issue.path[0] === 'files'))
  }

  const extraFile = GenerationSchema.safeParse({
    ...valid,
    files: [...valid.files, { path: 'src/hooks/useCart.js', content: 'export {}' }],
  })
  assert.equal(extraFile.success, false)
  if (!extraFile.success) {
    assert.ok(extraFile.error.issues.some((issue) =>
      issue.code === 'custom' && issue.path[0] === 'files' && issue.path[1] === 2))
  }

  const missingFile = GenerationSchema.safeParse({
    ...valid,
    files: [valid.files[0]],
  })
  assert.equal(missingFile.success, false)
  if (!missingFile.success) {
    assert.ok(missingFile.error.issues.some((issue) =>
      issue.code === 'custom' && issue.path[0] === 'plan' && issue.path[1] === 'filePaths'))
  }
})

test('PlanDelta is a descriptive v1 shape and rejects arbitrary paths', () => {
  assert.equal(PlanDeltaSchema.safeParse({
    requestedChange: 'Add a cart summary',
    affectedRequirements: ['checkout'],
    affectedRoutes: ['/cart'],
    affectedFiles: ['src/components/CartSummary.jsx'],
  }).success, true)
  assert.equal(PlanDeltaSchema.safeParse({
    requestedChange: 'Write outside the app',
    affectedRequirements: [],
    affectedRoutes: [],
    affectedFiles: ['../../package.json'],
  }).success, false)
})

test('PlanDelta accepts its valid fixture and rejects duplicate affected entities and operation fields', () => {
  assert.equal(PlanDeltaSchema.safeParse(deltaFixture()).success, true)
  assert.equal(PlanDeltaSchema.safeParse({
    ...deltaFixture(),
    affectedFiles: ['src/components/Cart.jsx', 'src/components/Cart.jsx'],
  }).success, false)
  assert.equal(PlanDeltaSchema.safeParse({
    ...deltaFixture(),
    operation: 'add',
  }).success, false)
})

test('applyDelta rejects valid-but-unsupported deltas deterministically without mutating inputs', () => {
  const plan = planFixture()
  const delta = deltaFixture()
  const originalPlan = structuredClone(plan)
  const originalDelta = structuredClone(delta)

  const captureError = () => {
    try {
      applyDelta(plan, delta)
    } catch (error) {
      assert.ok(error instanceof AppError)
      return { code: error.code, details: error.details }
    }
    assert.fail('A descriptive v1 delta must not be interpreted as a plan mutation')
  }

  const firstError = captureError()
  const secondError = captureError()
  assert.equal(firstError.code, 'PLAN_ERROR')
  assert.deepEqual(firstError.details, {
    affectedRequirements: delta.affectedRequirements,
    affectedRoutes: delta.affectedRoutes,
    affectedFiles: delta.affectedFiles,
  })
  assert.deepEqual(secondError, firstError)
  assert.deepEqual(plan, originalPlan)
  assert.deepEqual(delta, originalDelta)
})

test('applyDelta returns structured errors for invalid plans and invalid deltas', () => {
  const invalidPlan = { ...planFixture(), filePaths: ['../outside.jsx'] }
  assert.throws(
    () => applyDelta(invalidPlan, deltaFixture()),
    (error) => error instanceof AppError
      && error.code === 'PLAN_ERROR'
      && Array.isArray(error.details.issues)
      && error.details.issues.some((issue) => issue.path[0] === 'filePaths'),
  )

  assert.throws(
    () => applyDelta(planFixture(), { ...deltaFixture(), affectedFiles: ['../bad.jsx'] }),
    (error) => error instanceof AppError
      && error.code === 'PLAN_ERROR'
      && Array.isArray(error.details.issues)
      && error.details.issues.some((issue) => issue.path[0] === 'affectedFiles'),
  )
})

test('validateMergedPlan accepts valid plans and returns structured failures for invalid plans', () => {
  const result = validateMergedPlan(planFixture())
  assert.equal(result.success, true)
  if (result.success) assert.deepEqual(result.data.filePaths, planFixture().filePaths)

  const duplicateIds = planFixture()
  duplicateIds.requirements.push({ id: 'browse-products', description: 'Duplicate', acceptanceCriterion: 'Exists.' })
  const duplicateResult = validateMergedPlan(duplicateIds)
  assert.equal(duplicateResult.success, false)
  if (!duplicateResult.success) assert.ok(duplicateResult.errors.some((issue) => issue.path[0] === 'requirements'))

  const duplicateFiles = planFixture()
  duplicateFiles.filePaths.push('src/routes/home.jsx')
  assert.equal(validateMergedPlan(duplicateFiles).success, false)

  const badDependency = { ...planFixture(), dependencies: { react: 'latest' } }
  assert.equal(validateMergedPlan(badDependency).success, false)

  const badReference = { ...planFixture(), routes: [{ id: 'home', path: '/', component: 'src/routes/missing.jsx' }] }
  assert.equal(validateMergedPlan(badReference).success, false)

  const forbiddenPath = { ...planFixture(), filePaths: ['src/styles/global.css'] }
  assert.equal(validateMergedPlan(forbiddenPath).success, false)
})

test('validateMergedPlan reports duplicate file paths and identifiers with structured paths', () => {
  const duplicateFiles = planFixture()
  duplicateFiles.filePaths.push('src/routes/home.jsx')
  const fileResult = validateMergedPlan(duplicateFiles)
  assert.equal(fileResult.success, false)
  if (!fileResult.success) {
    assert.ok(fileResult.errors.some((issue) =>
      issue.code === 'custom' && issue.path[0] === 'filePaths'))
  }

  const duplicateRequirement = planFixture()
  duplicateRequirement.requirements.push({ ...duplicateRequirement.requirements[0] })
  const requirementResult = validateMergedPlan(duplicateRequirement)
  assert.equal(requirementResult.success, false)
  if (!requirementResult.success) {
    assert.ok(requirementResult.errors.some((issue) =>
      issue.code === 'custom' && issue.path[0] === 'requirements'))
  }

  const duplicateRoute = planFixture()
  duplicateRoute.routes.push({ ...duplicateRoute.routes[0], path: '/other' })
  const routeResult = validateMergedPlan(duplicateRoute)
  assert.equal(routeResult.success, false)
  if (!routeResult.success) {
    assert.ok(routeResult.errors.some((issue) =>
      issue.code === 'custom' && issue.path[0] === 'routes'))
  }
})

test('validateMergedPlan returns structured failures for unsafe dependencies and route references', () => {
  for (const plan of [
    { ...planFixture(), dependencies: { react: 'latest' } },
    { ...planFixture(), dependencies: { unapproved: '1.0.0' } },
    { ...planFixture(), routes: [{ ...planFixture().routes[0], component: 'src/routes/missing.jsx' }] },
    { ...planFixture(), filePaths: ['src/components/ui/Button.jsx'] },
    { ...planFixture(), filePaths: ['src/routes/home.tsx'] },
  ]) {
    const result = validateMergedPlan(plan)
    assert.equal(result.success, false)
    if (!result.success) assert.ok(result.errors.length > 0)
  }
})

test('validateMergedPlan accepts paths in all declared layers and the allowed integration file', () => {
  const paths = [
    ...ALLOWED_ROOTS.map((root, index) => `${root}layer${index}.jsx`),
    ...ALLOWED_SINGLE_FILES,
  ]
  const plan = {
    ...planFixture(),
    routes: [{ ...planFixture().routes[0], component: paths[0] }],
    filePaths: paths,
  }
  const result = validateMergedPlan(plan)
  assert.equal(result.success, true)
  assert.deepEqual(
    paths.map((path) => LAYERS.some((layer) => layer.endsWith('/')
      ? path.startsWith(layer)
      : path === layer)),
    paths.map(() => true),
  )
})

test('validateMergedPlan returns structured error objects instead of throwing', () => {
  const result = validateMergedPlan({
    ...planFixture(),
    routes: [{ id: 'home', path: '/', component: 'src/routes/missing.jsx' }],
  })
  assert.equal(result.success, false)
  if (!result.success) {
    assert.ok(result.errors.length > 0)
    for (const issue of result.errors) {
      assert.equal(typeof issue.code, 'string')
      assert.ok(Array.isArray(issue.path))
      assert.equal(typeof issue.message, 'string')
    }
  }
})
