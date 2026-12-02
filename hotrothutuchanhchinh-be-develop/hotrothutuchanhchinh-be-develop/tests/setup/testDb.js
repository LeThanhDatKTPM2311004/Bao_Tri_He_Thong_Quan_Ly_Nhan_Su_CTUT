import mongoose from 'mongoose';

export const assertSafeTestDatabaseUri = (uri) => {
  let databaseName = '';
  try {
    databaseName = decodeURIComponent(new URL(uri).pathname.replace(/^\//, ''));
  } catch {
    throw new Error('MONGO_URI_TEST không phải MongoDB URI hợp lệ.');
  }
  if (!/(^|[-_])test$/i.test(databaseName)) {
    throw new Error(
      `Từ chối dùng test DB «${databaseName || '(trống)'}»: tên database phải kết thúc bằng "test" để tránh xóa nhầm dữ liệu.`,
    );
  }
  return databaseName;
};

let connectedTestDatabaseName = null;

export const setupTestDb = async () => {
  const uri = process.env.MONGO_URI_TEST || 'mongodb://localhost:27017/tthc_test';
  connectedTestDatabaseName = assertSafeTestDatabaseUri(uri);
  await mongoose.connect(uri);
};

export const teardownTestDb = async () => {
  if (
    !connectedTestDatabaseName ||
    mongoose.connection.readyState !== 1 ||
    mongoose.connection.name !== connectedTestDatabaseName
  ) {
    throw new Error('Từ chối xóa database: không khớp database test đã xác nhận khi kết nối.');
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  connectedTestDatabaseName = null;
};
