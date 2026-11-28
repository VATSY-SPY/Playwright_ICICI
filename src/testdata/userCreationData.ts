export interface UserCreationData {
  /** Shown in the test title and report */
  scenario: string;
  roleLabel: string;
  profileName: string;
  category: string;
  sex: string;
  branchCode: string;
  designation: string;
  department: string;
}

// One object = one test run. Add a row to add a test.
// Login ID, name, employee code, email, external user code and password are
// generated at run time (they must be unique), so they are not stored here.
export const userCreationData: UserCreationData[] = [
  {
    scenario: 'Branch maker - Treasury dealer',
    roleLabel: '191901 - BRANCH MAKER1',
    profileName: 'RFXINPUT11 - RETAILFX INPUT A',
    category: 'Operations',
    sex: 'MALE',
    branchCode: '9997',
    designation: 'PE',
    department: 'Banking',
  },
  {
    scenario: 'Branch Checker - Operations executive',
    roleLabel: '191902 - BRANCH CHECKER1',
    profileName: 'RFXAUTH11 - RETAILFX AUTH A',
    category: 'Operations',
    sex: 'MALE',
    branchCode: '9997',
    designation: 'Executive',
    department: 'Banking',
  },
  // Template for more rows (use values that exist in your dropdowns):
  // {
  //   scenario: '...',
  //   roleLabel: '...',
  //   profileName: '...',
  //   category: '...',
  //   sex: '...',
  //   branchCode: '...',
  //   designation: '...',
  //   department: '...',
  // },
];
