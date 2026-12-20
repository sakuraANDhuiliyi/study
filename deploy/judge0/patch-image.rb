# Compatibility patch for Judge0 CE v1.13.1 / Resque 2.0.0.
# Sources: https://github.com/judge0/judge0/blob/v1.13.1/app/controllers/health_controller.rb
# https://github.com/resque/resque/blob/v2.0.0/lib/resque/worker.rb
module StudyJudgeImage
  def self.patch(root = '/api')
    patches = [
      ['app/controllers/health_controller.rb',
       'Resque.workers.first.try(:prune_dead_workers)',
       'Resque::Worker.new("*").prune_dead_workers'],
      ['scripts/server', 'export | sudo tee /api/environment',
       'export | sudo tee /api/environment >/dev/null'],
      ['scripts/workers', 'export | sudo tee /api/environment',
       'export | sudo tee /api/environment >/dev/null']
    ]
    # Validate every source before changing any file. Unexpected upstream changes fail the build.
    updated = patches.map do |relative, before, after|
      path = File.join(root, relative)
      source = File.read(path)
      raise 'Unexpected Judge0 source; compatibility patch refused' unless source.scan(before).length == 1
      [path, source.sub(before, after)]
    end
    updated.each { |path, source| File.write(path, source) }
  end
end

if $PROGRAM_NAME == __FILE__
  begin
    raise 'Unsupported image' unless ENV['JUDGE0_VERSION'] == '1.13.1'
    StudyJudgeImage.patch
  rescue StandardError
    abort 'Judge0 image compatibility patch refused; source files and environment were not printed'
  end
end
