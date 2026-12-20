# Validate the private file again inside the fixed image, including on VM/container restart.
module StudyJudgeConfig
  VERSION = '1.13.1'.freeze
  PRIVATE_FILE = '/judge0.conf'.freeze
  REFERENCE_FILE = '/study/judge0.conf.example'.freeze
  SECRET_KEYS = %w[AUTHN_TOKEN AUTHZ_TOKEN REDIS_PASSWORD POSTGRES_PASSWORD SECRET_KEY_BASE].freeze

  def self.parse(text)
    raise 'Invalid configuration' if text.bytesize > 16_384
    result = {}
    text.each_line do |line|
      line = line.chomp
      next if line.strip.empty? || line.lstrip.start_with?('#')
      item = /\A([A-Z][A-Z0-9_]*)=([A-Za-z0-9_.:-]*)\z/.match(line)
      raise 'Invalid configuration' unless item && !result.key?(item[1])
      result[item[1]] = item[2]
    end
    result
  end

  def self.validate(values, reference)
    raise 'Invalid configuration' unless values.keys.sort == reference.keys.sort
    reference.each do |key, value|
      raise 'Invalid configuration' if !value.empty? && values[key] != value
    end
    SECRET_KEYS.each do |key|
      raise 'Invalid configuration' unless /\A[a-f0-9]{64,128}\z/.match?(values.fetch(key, ''))
    end
    raise 'Invalid configuration' unless SECRET_KEYS.map { |key| values[key] }.uniq.length == SECRET_KEYS.length
    values
  end

  def self.read(path = PRIVATE_FILE, reference_path = REFERENCE_FILE, expected_uid: 1000)
    File.open(path, File::RDONLY | File::NOFOLLOW | File::NONBLOCK) do |file|
      stat = file.stat
      raise 'Invalid private file' unless stat.file? && stat.nlink == 1 &&
                                        stat.size <= 16_384 && (stat.mode & 0o777) == 0o600 &&
                                        stat.uid == expected_uid
      validate(parse(file.read(16_385)), parse(File.read(reference_path)))
    end
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    raise 'Unsupported runtime' unless ENV['JUDGE0_VERSION'] == StudyJudgeConfig::VERSION && Process.uid == 1000
    StudyJudgeConfig.read
  rescue StandardError
    warn 'Judge0 private configuration validation failed; no configuration values were printed'
    exit 1
  end
end
